"""Unit tests for the ``GET /health/workers`` diagnostic service."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from app.core import worker_health
from app.core.clock import FrozenClock
from app.core.worker_health import (
    BEAT_HEARTBEAT_KEY,
    BEAT_HEARTBEAT_STALE_SECONDS,
    BeatHeartbeatResult,
    WorkerHealthService,
    WorkerPingResult,
    read_beat_heartbeat,
)
from app.workers import health_probe
from app.workers.health_probe import ping_celery_workers

_T0 = datetime(2031, 1, 1, 12, 0, tzinfo=UTC)


async def test_service_reports_ok_when_workers_and_beat_are_healthy() -> None:
    async def ping(timeout: float) -> WorkerPingResult:
        assert timeout == 1.0
        return WorkerPingResult(ok=True, workers=("celery@w1",))

    async def beat(now: datetime) -> BeatHeartbeatResult:
        assert now == _T0
        return BeatHeartbeatResult(
            status="ok",
            last_seen_at=_T0 - timedelta(seconds=5),
            age_seconds=5.0,
        )

    report = await WorkerHealthService(
        clock=FrozenClock(_T0), ping_workers=ping, read_beat=beat
    ).check()
    assert report.status == "ok"
    body = report.as_dict()
    assert body["status"] == "ok"
    assert body["workers"] == {
        "status": "ok",
        "count": 1,
        "names": ["celery@w1"],
        "timeout_seconds": 1.0,
    }
    assert body["beat"]["status"] == "ok"
    assert body["beat"]["age_seconds"] == 5.0
    assert body["beat"]["stale_after_seconds"] == BEAT_HEARTBEAT_STALE_SECONDS
    assert body["beat"]["last_seen_at"] is not None


@pytest.mark.parametrize(
    ("ping_result", "beat_result", "worker_status", "beat_status"),
    [
        (
            WorkerPingResult(ok=False, error="no_workers"),
            BeatHeartbeatResult(status="ok", age_seconds=1.0),
            "down",
            "ok",
        ),
        (
            WorkerPingResult(ok=True, workers=("celery@w1",)),
            BeatHeartbeatResult(status="stale", age_seconds=500.0),
            "ok",
            "stale",
        ),
        (
            WorkerPingResult(ok=True, workers=("celery@w1",)),
            BeatHeartbeatResult(status="missing"),
            "ok",
            "missing",
        ),
        (
            WorkerPingResult(ok=True, workers=("celery@w1",)),
            BeatHeartbeatResult(status="unavailable"),
            "ok",
            "unavailable",
        ),
    ],
)
async def test_service_degrades_when_either_signal_is_unhealthy(
    ping_result: WorkerPingResult,
    beat_result: BeatHeartbeatResult,
    worker_status: str,
    beat_status: str,
) -> None:
    async def ping(timeout: float) -> WorkerPingResult:
        return ping_result

    async def beat(now: datetime) -> BeatHeartbeatResult:
        return beat_result

    report = await WorkerHealthService(
        clock=FrozenClock(_T0), ping_workers=ping, read_beat=beat
    ).check()
    assert report.status == "degraded"
    body = report.as_dict()
    assert body["workers"]["status"] == worker_status
    assert body["beat"]["status"] == beat_status


async def test_service_fails_closed_when_probes_raise() -> None:
    async def ping(timeout: float) -> WorkerPingResult:
        raise RuntimeError("broker down")

    async def beat(now: datetime) -> BeatHeartbeatResult:
        raise RuntimeError("redis down")

    report = await WorkerHealthService(
        clock=FrozenClock(_T0), ping_workers=ping, read_beat=beat
    ).check()
    assert report.status == "degraded"
    body = report.as_dict()
    assert body["workers"]["status"] == "down"
    assert body["beat"]["status"] == "unavailable"


class _StubRedis:
    def __init__(self, value: object) -> None:
        self._value = value

    async def get(self, key: str) -> object:
        assert key == BEAT_HEARTBEAT_KEY
        return self._value

    async def aclose(self) -> None:
        return None


async def test_read_beat_heartbeat_judges_freshness_and_malformed_values(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _install(value: object) -> None:
        monkeypatch.setattr(
            worker_health.aioredis,
            "from_url",
            lambda *args, **kwargs: _StubRedis(value),
        )

    _install((_T0 - timedelta(seconds=30)).isoformat())
    fresh = await read_beat_heartbeat(_T0, redis_url="redis://test/0")
    assert fresh.status == "ok"
    assert fresh.age_seconds == 30.0

    _install((_T0 - timedelta(seconds=500)).isoformat())
    stale = await read_beat_heartbeat(_T0, redis_url="redis://test/0")
    assert stale.status == "stale"

    _install(None)
    assert (await read_beat_heartbeat(_T0, redis_url="redis://test/0")).status == (
        "missing"
    )

    _install("not-a-timestamp")
    assert (await read_beat_heartbeat(_T0, redis_url="redis://test/0")).status == (
        "missing"
    )

    _install((_T0 - timedelta(seconds=10)).isoformat().encode("utf-8"))
    decoded = await read_beat_heartbeat(_T0, redis_url="redis://test/0")
    assert decoded.status == "ok"
    assert decoded.age_seconds == 10.0

    _install("2031-01-01T12:00:00")  # naive -> rejected as missing
    assert (await read_beat_heartbeat(_T0, redis_url="redis://test/0")).status == (
        "missing"
    )


async def test_read_beat_heartbeat_reports_unavailable_on_redis_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class _BrokenRedis:
        async def get(self, key: str) -> object:
            raise ConnectionError("redis down")

        async def aclose(self) -> None:
            return None

    monkeypatch.setattr(
        worker_health.aioredis,
        "from_url",
        lambda *args, **kwargs: _BrokenRedis(),
    )
    result = await read_beat_heartbeat(_T0, redis_url="redis://test/0")
    assert result.status == "unavailable"


class _PingControl:
    def __init__(
        self,
        replies: object = None,
        *,
        error: Exception | None = None,
    ) -> None:
        self.replies = replies
        self.error = error
        self.timeout: float | None = None

    def ping(self, timeout: float) -> object:
        self.timeout = timeout
        if self.error is not None:
            raise self.error
        return self.replies


def _install_celery_control(
    monkeypatch: pytest.MonkeyPatch, control: _PingControl
) -> None:
    class _App:
        def __init__(self) -> None:
            self.control = control

    monkeypatch.setattr(health_probe, "get_celery_app", lambda: _App())


async def test_ping_celery_workers_collects_pong_workers_only(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    control = _PingControl(
        [
            {"celery@b": {"ok": "pong"}, "celery@a": {"ok": "pong"}},
            "not-a-dict",
            {"celery@a": {"ok": "pong"}},
            {"celery@c": {"ok": "not-pong"}, "celery@d": "bad"},
        ]
    )
    _install_celery_control(monkeypatch, control)

    result = await ping_celery_workers(timeout=0.25)
    assert result == WorkerPingResult(ok=True, workers=("celery@a", "celery@b"))
    assert control.timeout == 0.25


@pytest.mark.parametrize("replies", [None, [], [{"celery@a": {"ok": "no"}}]])
async def test_ping_celery_workers_reports_no_workers(
    monkeypatch: pytest.MonkeyPatch, replies: object
) -> None:
    _install_celery_control(monkeypatch, _PingControl(replies))
    result = await ping_celery_workers(timeout=0.01)
    assert result.ok is False
    assert result.error == "no_workers"


async def test_ping_celery_workers_fails_closed_on_broker_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_celery_control(
        monkeypatch, _PingControl(error=RuntimeError("broker down"))
    )
    result = await ping_celery_workers(timeout=0.01)
    assert result.ok is False
    assert result.error == "unavailable"


async def test_ping_celery_workers_fails_closed_on_timeout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _timeout(awaitable: object, timeout: float) -> object:
        awaitable.close()  # type: ignore[attr-defined]
        raise TimeoutError

    monkeypatch.setattr(health_probe.asyncio, "wait_for", _timeout)
    result = await ping_celery_workers(timeout=0.01)
    assert result.ok is False
    assert result.error == "timeout"


async def test_service_caches_report_within_ttl() -> None:
    calls = 0

    async def ping(timeout: float) -> WorkerPingResult:
        nonlocal calls
        calls += 1
        return WorkerPingResult(ok=True, workers=("celery@w1",))

    async def beat(now: datetime) -> BeatHeartbeatResult:
        return BeatHeartbeatResult(status="ok", last_seen_at=now, age_seconds=0.0)

    service = WorkerHealthService(
        clock=FrozenClock(_T0),
        ping_workers=ping,
        read_beat=beat,
        cache_ttl_seconds=5.0,
    )
    first = await service.check()
    second = await service.check()
    assert first is second
    assert calls == 1


def test_record_beat_heartbeat_writes_key_with_ttl(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import redis

    captured: dict[str, object] = {}

    class _StubSyncRedis:
        def set(self, key: str, value: str, ex: int) -> None:
            captured["key"] = key
            captured["value"] = value
            captured["ex"] = ex

        def close(self) -> None:
            captured["closed"] = True

    monkeypatch.setattr(
        redis.Redis,
        "from_url",
        classmethod(lambda cls, url, **kwargs: _StubSyncRedis()),
    )
    result = worker_health.record_beat_heartbeat(now=_T0, redis_url="redis://test/0")
    assert result == _T0
    assert captured["key"] == BEAT_HEARTBEAT_KEY
    assert captured["value"] == _T0.isoformat()
    assert captured["ex"] == worker_health.BEAT_HEARTBEAT_TTL_SECONDS
    assert captured["closed"] is True
