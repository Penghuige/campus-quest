# backend/app/main.py
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI
from fastapi.responses import JSONResponse

from app.core import rbac
from app.core.clock import SystemClock
from app.core.config import get_settings
from app.core.errors import register_exception_handlers
from app.core.observability import RequestIDMiddleware
from app.core.readiness import ReadinessRegistry, get_readiness_registry
from app.core.worker_health import (
    WORKER_HEALTH_CACHE_TTL_SECONDS,
    WorkerHealthService,
    get_worker_health_service,
)
from app.integrations import rate_limit
from app.modules.audit import router as audit_router
from app.modules.community import router as community_router
from app.modules.identity import (
    admin_router as identity_admin_router,
)
from app.modules.identity import (
    auth_router as identity_auth_router,
)
from app.modules.identity import (
    profile_router as identity_profile_router,
)
from app.modules.identity import routing_common as identity_routing_common
from app.modules.identity import (
    staff_router as identity_staff_router,
)
from app.modules.identity import (
    users_router as identity_users_router,
)
from app.modules.identity.admin_router import require_management_network_from_store
from app.modules.identity.dependencies import get_actor, require_admin_actor
from app.modules.innovation import aggregated as innovation_aggregated
from app.modules.innovation.privacy import InnovationPrivacyMiddleware
from app.modules.notifications import router as notifications_router
from app.modules.points import admin_router as points_admin_router
from app.modules.points import router as points_router
from app.modules.rankings import router as rankings_router
from app.modules.submissions import router as submissions_router
from app.modules.system import router as system_router
from app.modules.tasks import router as tasks_router
from app.workers.celery_app import get_celery_app
from app.workers.health_probe import ping_celery_workers


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
    # Bind the shared Celery app in the API process: nothing else here
    # constructs one, so without this call `shared_task` proxies (modules
    # enqueue deadline/validation jobs from request handlers — the
    # submissions router's validation dispatch is the live example) would
    # resolve to Celery's fallback default app and its amqp://guest@
    # localhost broker instead of the settings-configured Redis URL.
    # Construction makes it the current app; get_celery_app also sets it
    # as the process-wide default.
    get_celery_app()
    yield


def create_app() -> FastAPI:
    # Interactive API docs are a development convenience (hardening D-3):
    # /docs, /redoc, and /openapi.json hand an attacker a complete route
    # map of the deployment (spec §33.1 posture), so environment=
    # production mounts none of them; development keeps the defaults.
    settings = get_settings()
    # e2e battery only (CQ_E2E_LOGIN_RATELIMIT): raise the login family
    # buckets to battery scale at assembly. Default deployments skip
    # this entirely — byte-identical limits (the relief's own tests pin
    # the default shape).
    if settings.e2e_login_ratelimit:
        rate_limit.apply_e2e_login_relief()
    docs_disabled = settings.environment == "production"
    app = FastAPI(
        title="智汇华师 API",
        lifespan=_lifespan,
        docs_url=None if docs_disabled else "/docs",
        redoc_url=None if docs_disabled else "/redoc",
        openapi_url=None if docs_disabled else "/openapi.json",
    )
    app.add_middleware(RequestIDMiddleware)
    register_exception_handlers(app)

    # Identity API: typed-exception envelope handlers first, then the
    # auth/profile/staff routers under the spec §28 prefix (the split of
    # the former single identity router; URL surface unchanged).
    identity_routing_common.register_identity_exception_handlers(app)
    app.include_router(identity_auth_router.router, prefix="/api/v1")
    app.include_router(identity_profile_router.router, prefix="/api/v1")
    app.include_router(identity_users_router.router, prefix="/api/v1")
    app.include_router(identity_staff_router.router, prefix="/api/v1")

    # Tasks/claims API: its typed exceptions subclass BusinessError
    # (rendered by the core handler), so only the endpoint-limiter mapping
    # needs registering before the mount.
    tasks_router.register_tasks_exception_handlers(app)
    app.include_router(tasks_router.router, prefix="/api/v1")

    # Submissions/review API: same posture — BusinessError subclasses
    # render through the core handler, the endpoint-limiter mapping
    # registers here (identical render, last-writer-wins is harmless).
    submissions_router.register_submissions_exception_handlers(app)
    app.include_router(submissions_router.router, prefix="/api/v1")

    # Points/rewards + rankings/growth APIs: every typed exception in
    # both modules subclasses BusinessError with its frozen code/status,
    # so the core envelope handler alone covers them — no module-local
    # handler registration, no rate-limit mapping (spec §33.1 names no
    # bucket for these surfaces in V1).
    app.include_router(points_router.router, prefix="/api/v1")
    app.include_router(rankings_router.router, prefix="/api/v1")

    # Community API (comments/votes/reactions/reports/ratings, spec
    # §20-§24): same shape — BusinessError subclasses render through the
    # core handler, and this module's two transport mappings (the
    # endpoint limiter's 429 and RATING_NOT_ELIGIBLE) register before the
    # mount.
    community_router.register_community_exception_handlers(app)
    app.include_router(community_router.router, prefix="/api/v1")

    # Notifications API (plan 07 T8): the student inbox + mark-read and
    # the staff failure query. Every typed exception its handlers raise
    # subclasses BusinessError, so the core envelope handler covers it
    # and no module-local registration is needed.
    app.include_router(notifications_router.router, prefix="/api/v1")

    # System settings admin API (PR #2 hardening step 8; Plan 08 T5/T9):
    # the audited settings surface — the full registry keys plus the
    # effective-term read. Typed BusinessError family, core envelope
    # handler; the router mounts the store-backed management-network
    # guard itself (the W4 footgun closure).
    app.include_router(system_router.router, prefix="/api/v1")

    # Admin operations surfaces (Plan 08 T9): audit search + state
    # repairs, account governance (whitelist/status/staff invitations),
    # and points/reward/template administration. Every route in the
    # three routers composes require_admin_actor with the store-backed
    # management-network guard and threads AuditContext; their typed
    # exceptions all subclass BusinessError, so the core envelope
    # handler covers them with no module-local registration.
    app.include_router(audit_router.router, prefix="/api/v1")
    app.include_router(identity_admin_router.router, prefix="/api/v1")
    app.include_router(points_admin_router.router, prefix="/api/v1")

    # Innovation module (talent, batch 1): one aggregate entry, mounted
    # once per the boundary covenant — the module composes its own
    # sub-routers under /ie/... and its BusinessError family renders
    # through the core envelope handler. The privacy middleware forces
    # private, no-store on every /api/v1/ie/ response, success and
    # error alike.
    app.include_router(innovation_aggregated.router, prefix="/api/v1")
    app.add_middleware(InnovationPrivacyMiddleware)

    # Composition-root wiring for core's role-guard seam (app/core/rbac.py):
    # the identity module's actor dependency IS the bearer provider. Done
    # once, here — an unwired guard must fail loudly (500), never silently
    # as "deny everyone". `require_role` consumers reach the provider
    # through `get_role_bearer`.
    app.dependency_overrides[rbac.get_role_bearer] = get_actor

    @app.get("/health/live")
    async def live() -> dict[str, str]:
        # Liveness never consults dependencies (spec §34): the process being
        # up is enough, so a Redis outage must not fail this endpoint.
        return {"status": "ok"}

    @app.get("/health/ready")
    async def ready(
        registry: Annotated[ReadinessRegistry, Depends(get_readiness_registry)],
    ) -> JSONResponse:
        # Returned directly (not raised): unavailability is a health signal,
        # not an error, so it bypasses the §29 error envelope handlers.
        report = await registry.check()
        return JSONResponse(
            content={"status": report.status, "components": report.components},
            status_code=200 if report.status == "available" else 503,
        )

    worker_health_service = WorkerHealthService(
        clock=SystemClock(),
        ping_workers=ping_celery_workers,
        cache_ttl_seconds=WORKER_HEALTH_CACHE_TTL_SECONDS,
    )
    app.dependency_overrides[get_worker_health_service] = lambda: worker_health_service

    @app.get(
        "/health/workers",
        dependencies=[
            Depends(require_admin_actor),
            Depends(require_management_network_from_store),
        ],
    )
    async def workers_health(
        service: Annotated[WorkerHealthService, Depends(get_worker_health_service)],
    ) -> JSONResponse:
        """Diagnostic: Celery worker ping + beat heartbeat. Not part of
        /health/ready's required-component contract (spec §34 stays
        PostgreSQL + Redis only); 200 when both signals are healthy, 503
        otherwise, with the per-signal detail in the body."""
        report = await service.check()
        return JSONResponse(
            content=report.as_dict(),
            status_code=200 if report.status == "ok" else 503,
        )

    return app


app = create_app()
