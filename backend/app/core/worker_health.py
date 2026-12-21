"""Background-worker diagnostics for ``GET /health/workers``.

This is a DIAGNOSTIC surface, deliberately separate from ``/health/ready``:
readiness keeps its spec §34 contract (PostgreSQL + Redis only) so an
operator can route traffic to an API instance whose Celery workers are
down, while still seeing the worker state on demand.

Two signals:

- **Celery worker ping** — ``app.control.ping(timeout=...)`` with a short
  bounded timeout (default 1s), executed in a worker thread and wrapped in
  an ``asyncio.wait_for`` budget so a wedged broker cannot stall the HTTP
  handler. Replies name the responding workers; zero replies is ``down``.
- **Beat heartbeat** — the beat schedule runs ``workers.beat_heartbeat``
  every ``BEAT_HEARTBEAT_INTERVAL_SECONDS`` and writes an ISO-8601 instant
  to Redis (``BEAT_HEARTBEAT_KEY``). The endpoint reads the instant and
  reports ``ok`` while it is younger than ``BEAT_HEARTBEAT_STALE_SECONDS``
  (``stale`` when older, ``missing`` when never written, ``unavailable``
  when Redis cannot be read).

The service is injectable (ping/beat callables + clock) so unit tests can
exercise every state without a broker or Redis. The Celery control-ping
implementation lives in ``app.workers.health_probe`` and is injected at
the composition root so ``app.core`` never imports ``app.workers``.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import redis.asyncio as aioredis

from app.core.clock import Clock, SystemClock
from app.core.config import get_settings

#: Redis key holding the latest beat heartbeat ISO-8601 instant.
BEAT_HEARTBEAT_KEY = "campusquest:beat:heartbeat"
#: Beat schedule cadence for ``workers.beat_heartbeat``.
BEAT_HEARTBEAT_INTERVAL_SECONDS = 30.0
#: A heartbeat older than this is reported ``stale`` (four missed beats).
BEAT_HEARTBEAT_STALE_SECONDS = 120.0
#: Heartbeat key TTL — long enough to distinguish stale from missing.
BEAT_HEARTBEAT_TTL_SECONDS = 3600
#: Short probe budget shared with readiness' boundedness philosophy.
WORKER_PING_TIMEOUT_SECONDS = 1.0
#: Short result cache TTL at the composition root to avoid ping storms.
WORKER_HEALTH_CACHE_TTL_SECONDS = 5.0


@dataclass(frozen=True, slots=True)
class WorkerPingResult:
    """Result of one Celery control ping."""

    ok: bool
    workers: tuple[str, ...] = ()
    error: str | None = None


@dataclass(frozen=True, slots=True)
class BeatHeartbeatResult:
    """Result of reading the beat heartbeat key."""

    status: str
    last_seen_at: datetime | None = None
    age_seconds: float | None = None


@dataclass(frozen=True, slots=True)
class WorkerHealthReport:
    """Top-level diagnostic report; ``status`` is ``ok`` only when both
    the worker ping succeeded and the beat heartbeat is fresh."""

    status: str
    workers: WorkerPingResult
    beat: BeatHeartbeatResult
    timeout_seconds: float

    def as_dict(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "workers": {
                "status": "ok" if self.workers.ok else "down",
                "count": len(self.workers.workers),
                "names": list(self.workers.workers),
                "timeout_seconds": self.timeout_seconds,
            },
            "beat": {
                "status": self.beat.status,
                "last_seen_at": (
                    self.beat.last_seen_at.isoformat()
                    if self.beat.last_seen_at is not None
                    else None
                ),
                "age_seconds": (
                    round(self.beat.age_seconds, 3)
                    if self.beat.age_seconds is not None
                    else None
                ),
                "stale_after_seconds": BEAT_HEARTBEAT_STALE_SECONDS,
            },
        }


async def read_beat_heartbeat(
    now: datetime, *, redis_url: str | None = None
) -> BeatHeartbeatResult:
    """Read and judge the beat heartbeat key from Redis (bounded)."""
    url = redis_url if redis_url is not None else get_settings().redis_url
    client = aioredis.from_url(
        url,
        socket_connect_timeout=WORKER_PING_TIMEOUT_SECONDS,
        socket_timeout=WORKER_PING_TIMEOUT_SECONDS,
    )
    try:
        raw = await asyncio.wait_for(
            client.get(BEAT_HEARTBEAT_KEY),
            timeout=WORKER_PING_TIMEOUT_SECONDS + 0.5,
        )
    except Exception:  # noqa: BLE001 - diagnostic must fail closed
        return BeatHeartbeatResult(status="unavailable")
    finally:
        await client.aclose()
    if raw is None:
        return BeatHeartbeatResult(status="missing")
    if isinstance(raw, bytes):
        raw = raw.decode("utf-8", errors="replace")
    try:
        last_seen = datetime.fromisoformat(str(raw))
    except ValueError:
        return BeatHeartbeatResult(status="missing")
    if last_seen.tzinfo is None or last_seen.utcoffset() is None:
        return BeatHeartbeatResult(status="missing")
    age = max((now - last_seen).total_seconds(), 0.0)
    status = "ok" if age <= BEAT_HEARTBEAT_STALE_SECONDS else "stale"
    return BeatHeartbeatResult(status=status, last_seen_at=last_seen, age_seconds=age)


def record_beat_heartbeat(*, now: datetime, redis_url: str) -> datetime:
    """Write the beat heartbeat instant to Redis (sync, called from the
    Celery beat task). Raises on Redis failure so the worker log shows
    the problem; the health endpoint then reports ``missing``/``stale``."""
    import redis

    client = redis.Redis.from_url(
        redis_url,
        socket_connect_timeout=WORKER_PING_TIMEOUT_SECONDS,
        socket_timeout=WORKER_PING_TIMEOUT_SECONDS,
    )
    try:
        client.set(
            BEAT_HEARTBEAT_KEY,
            now.isoformat(),
            ex=BEAT_HEARTBEAT_TTL_SECONDS,
        )
    finally:
        client.close()
    return now


PingWorkers = Callable[[float], Awaitable[WorkerPingResult]]
ReadBeat = Callable[[datetime], Awaitable[BeatHeartbeatResult]]


async def _unconfigured_ping(_timeout: float) -> WorkerPingResult:
    return WorkerPingResult(ok=False, error="unconfigured")


class WorkerHealthService:
    """Composes the worker ping and beat heartbeat into one report."""

    def __init__(
        self,
        *,
        clock: Clock,
        ping_workers: PingWorkers | None = None,
        read_beat: ReadBeat | None = None,
        ping_timeout: float = WORKER_PING_TIMEOUT_SECONDS,
        cache_ttl_seconds: float = 0.0,
    ) -> None:
        self._clock = clock
        self._ping_workers = (
            ping_workers if ping_workers is not None else _unconfigured_ping
        )
        self._read_beat = read_beat if read_beat is not None else read_beat_heartbeat
        self._ping_timeout = ping_timeout
        self._cache_ttl_seconds = cache_ttl_seconds
        self._lock = asyncio.Lock()
        self._cached_at: datetime | None = None
        self._cached_report: WorkerHealthReport | None = None

    async def check(self) -> WorkerHealthReport:
        now = self._clock.now()
        if (
            self._cache_ttl_seconds > 0
            and self._cached_report is not None
            and self._cached_at is not None
            and (now - self._cached_at).total_seconds() < self._cache_ttl_seconds
        ):
            return self._cached_report
        async with self._lock:
            now = self._clock.now()
            if (
                self._cache_ttl_seconds > 0
                and self._cached_report is not None
                and self._cached_at is not None
                and (now - self._cached_at).total_seconds() < self._cache_ttl_seconds
            ):
                return self._cached_report
            try:
                workers = await self._ping_workers(self._ping_timeout)
            except Exception:  # noqa: BLE001 - diagnostic must fail closed
                workers = WorkerPingResult(ok=False, error="unavailable")
            try:
                beat = await self._read_beat(now)
            except Exception:  # noqa: BLE001 - diagnostic must fail closed
                beat = BeatHeartbeatResult(status="unavailable")
            status = "ok" if (workers.ok and beat.status == "ok") else "degraded"
            report = WorkerHealthReport(
                status=status,
                workers=workers,
                beat=beat,
                timeout_seconds=self._ping_timeout,
            )
            if self._cache_ttl_seconds > 0:
                self._cached_at = now
                self._cached_report = report
            return report


def get_worker_health_service() -> WorkerHealthService:
    """FastAPI dependency seam (wired at composition root ``app.main``)."""
    return WorkerHealthService(clock=SystemClock())
