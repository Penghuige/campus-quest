# backend/tests/unit/test_health.py
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.worker_health import (
    BeatHeartbeatResult,
    WorkerHealthReport,
    WorkerHealthService,
    WorkerPingResult,
    get_worker_health_service,
)
from app.main import create_app
from app.modules.identity.admin_router import require_management_network_from_store
from app.modules.identity.dependencies import require_admin_actor
from app.modules.identity.enums import Role
from app.modules.identity.events import Actor


def test_live_endpoint_returns_ok() -> None:
    client = TestClient(create_app())
    response = client.get("/health/live")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def _frozen_report(*, workers_ok: bool, beat_status: str = "ok") -> WorkerHealthReport:
    now = datetime(2031, 1, 1, 12, 0, tzinfo=UTC)
    return WorkerHealthReport(
        status="ok" if workers_ok and beat_status == "ok" else "degraded",
        workers=(
            WorkerPingResult(ok=True, workers=("celery@w1",))
            if workers_ok
            else WorkerPingResult(ok=False, error="no_workers")
        ),
        beat=BeatHeartbeatResult(
            status=beat_status,
            last_seen_at=now - timedelta(seconds=5) if beat_status == "ok" else None,
            age_seconds=5.0 if beat_status == "ok" else None,
        ),
        timeout_seconds=1.0,
    )


class _StubHealthService(WorkerHealthService):
    def __init__(self, report: WorkerHealthReport) -> None:
        self._report = report

    async def check(self) -> WorkerHealthReport:
        return self._report


def _admin_app(report: WorkerHealthReport):
    app = create_app()
    app.dependency_overrides[require_admin_actor] = lambda: Actor(
        user_id=uuid4(), role=Role.ADMIN
    )
    app.dependency_overrides[require_management_network_from_store] = lambda: None
    app.dependency_overrides[get_worker_health_service] = lambda: _StubHealthService(
        report
    )
    return app


def test_workers_health_requires_authentication() -> None:
    app = create_app()
    app.dependency_overrides[require_management_network_from_store] = lambda: None
    client = TestClient(app)
    response = client.get("/health/workers")
    assert response.status_code == 401


def test_workers_health_returns_200_when_workers_and_beat_ok() -> None:
    app = _admin_app(_frozen_report(workers_ok=True))
    client = TestClient(app)
    response = client.get("/health/workers")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["workers"] == {
        "status": "ok",
        "count": 1,
        "names": ["celery@w1"],
        "timeout_seconds": 1.0,
    }
    assert body["beat"]["status"] == "ok"
    assert body["beat"]["stale_after_seconds"] == 120.0


def test_workers_health_returns_503_when_degraded() -> None:
    app = _admin_app(_frozen_report(workers_ok=False, beat_status="stale"))
    client = TestClient(app)
    response = client.get("/health/workers")
    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "degraded"
    assert body["workers"]["status"] == "down"
    assert body["beat"]["status"] == "stale"


def test_real_default_dependency_is_injectable() -> None:
    # The real provider is a WorkerHealthService factory; the endpoint
    # override above targets the exact object main.py depends on.
    assert isinstance(get_worker_health_service(), WorkerHealthService)
