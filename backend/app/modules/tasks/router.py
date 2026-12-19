# backend/app/modules/tasks/router.py
"""Task/claim HTTP API: thin routes + the module's composition root.

Spec §6-§9 (tasks/assignments/claims/deadlines), §28 (``/api/v1`` prefix
and URL shapes), §29 (envelope), §33.1 (rate limit), §40/§42 (privacy:
card fields, no Assignment lists, own-claim-only platform/keyword), §41
(Teacher workbench); backend-engineering §3 (router standard), §9 (DTO
separation), §16 (security boundary).

Every route is thin — parse transport input, resolve dependencies, call
one service, serialize an explicit DTO — and owns no persistence logic.
The heavier design decisions live here:

Endpoints
---------

Student surfaces, split by role policy (spec §4.1: 领取/放弃/claim
history are Student capabilities — Teacher/Admin never enter the claim
lifecycle; browsing stays broader so staff can inspect the published
catalogue):

===========  =========================================================
Method path  Purpose
===========  =========================================================
GET          ``/tasks`` — offset-paginated PUBLISHED cards (§42);
             ``require_active_actor``: any ACTIVE role may browse.
GET          ``/tasks/{task_id}`` — published detail + own claim;
             ``require_active_actor`` (same browsing policy).
POST         ``/tasks/{task_id}/claim`` — random claim (§8.3);
             ``require_active_student_actor``.
GET          ``/me/claims`` — own claim history (all statuses);
             ``require_active_student_actor`` (a Student surface by
             policy: staff never own claims, and a 403 pins that
             boundary instead of an empty list).
POST         ``/claims/{claim_id}/abandon`` — abandon + release (§8.5);
             ``require_active_student_actor``.
===========  =========================================================

A non-STUDENT role on the three claim-lifecycle routes gets
``PERMISSION_DENIED`` (403) — a role mismatch is a permission outcome,
not an account-state one, so an inactive STUDENT keeps the distinct
``ACCOUNT_NOT_ACTIVE`` answer. The services re-check the same invariant
under the user-row lock (see claim_service / abandon_service).

Teacher surfaces (``require_staff_management_actor``; spec §4.2-§4.3,
§33.4 — staff role + ACTIVE; ownership/collaborator checks live in the
services):

===========  =========================================================
Method path  Purpose
===========  =========================================================
GET          ``/teacher/tasks`` — workbench list: own + collaborated
             tasks, every status incl. DRAFT (§41).
GET          ``/teacher/tasks/{task_id}`` — full workbench detail incl.
             contract fields (owner/collaborator/Admin).
POST         ``/teacher/tasks`` — create DRAFT.
PATCH        ``/teacher/tasks/{task_id}`` — edit under the V1 rule.
POST         ``/teacher/tasks/{task_id}/publish|pause|resume|close|archive``
POST         ``/teacher/tasks/{task_id}/assignments/import/preview``
POST         ``/teacher/tasks/{task_id}/assignments/import/confirm``
PUT          ``/teacher/tasks/{task_id}/collaborators/{teacher_id}``
DELETE       ``/teacher/tasks/{task_id}/collaborators/{teacher_id}``
GET          ``/teacher/collaborator-candidates?q=`` — active Teacher
             directory search for the collaborator picker (bounded 20).
GET          ``/teacher/tasks/{task_id}/statistics``
===========  =========================================================

Status-code mapping
-------------------

Every tasks-module typed exception subclasses ``BusinessError`` and
reaches the core envelope handler unchanged — this table IS the mapping,
chosen for stability: the business-conflict family renders 409, state
gates 403, unknown aggregates 404.

============================================  =======================  ======
Typed exception                                Envelope code             HTTP
============================================  =======================  ======
``TaskNotFoundError`` (and the read side's     ``NOT_FOUND``              404
not-visible/unknown id paths:
a missing aggregate IS the system-404 semantic,
no registry change)
``UserNotFoundError``                          ``NOT_FOUND``              404
``ClaimNotFoundError``                         ``NOT_FOUND``              404
``CollaboratorNotFoundError``                  ``NOT_FOUND``              404
``InvalidPreviewTokenError``                   ``NOT_FOUND``              404
``ClaimNotOwnedError`` + every service/        ``PERMISSION_DENIED``      403
guard role/ownership denial
``AccountNotActiveError``                      ``ACCOUNT_NOT_ACTIVE``     403
``TaskNotClaimableError`` (incl. the publish   ``TASK_NOT_CLAIMABLE``     409
gate's cutoff block, aligned here)
``ClaimCutoffReachedError``                    ``CLAIM_CUTOFF_REACHED``   409
``AssignmentLimitReachedError``                ``ASSIGNMENT_LIMIT_REACHED`` 409
``ActiveClaimExistsError``                     ``TASK_ACTIVE_CLAIM_EXISTS`` 409
``NoAssignmentAvailableError``                 ``NO_ASSIGNMENT_AVAILABLE`` 409
``AbandonLimitReachedError``                   ``ABANDON_LIMIT_REACHED``  409
``ClaimNotAbandonableError``                   ``CLAIM_NOT_ABANDONABLE``  409
``DuplicateCollaboratorError``                 ``VALIDATION_ERROR``       409
``DuplicateAssignmentsError``                  ``VALIDATION_ERROR``       409
``IllegalTransitionError`` /                   ``VALIDATION_ERROR``       400
``ImmutableTaskFieldError`` / create-edit
field validation
``RateLimitExceededError``                     ``RATE_LIMITED``           429
============================================  =======================  ======

Other transport decisions
-------------------------

- **Pagination: offset** (the documented V1 choice) for ``/tasks`` and
  ``/me/claims`` — ``limit`` (1..50, default 20) + ``offset`` >= 0, with
  ``total`` so clients can render page counts. Cursor pagination
  revisits when the catalogue outgrows stable-offset assumptions.
- **Claim requests cannot choose work.** ``ClaimRequest`` is fieldless
  with ``extra="forbid"``: an ``assignment_id`` in the body is a 422
  before any service call (the test pins it); random allocation stays a
  server decision under lock (spec §8.3).
- **Import preview is a raw-body upload.** The file (CSV or XLSX, spec
  §7.1) travels as the request body instead of multipart — the importer
  wants bytes and sniffs the format itself (``import_parsing`` routes
  on the ZIP local-header magic, so the wire ``Content-Type`` is never
  consulted), the byte cap fast-fails before any parsing, and no
  form-multipart dependency is pulled in for one file field.
- **Rate limiting (spec §33.1)** on claim + abandon, normalized to the
  authenticated user id through the shared ``RateLimiter`` port and
  ``RATE_LIMIT_RULES`` (``tasks:claim``, ``claims:abandon``); an
  exhausted window renders the 429 envelope. These windows are
  anti-hammering — the business ceilings (§8.2 quota, §8.5 daily cap)
  live in the services.
- **No CSRF obligation here.** The refresh cookie is scoped to
  ``/api/v1/auth`` (identity module's auth routes); these routes
  authorize purely by Bearer header, so no ambient cookie authority
  exists to forge with.
- **Providers are the module composition root.** The Redis client is
  process-cached; services are assembled per request from injected
  clock/settings/publisher dependencies, so tests override a dependency,
  never service internals. ``Settings``-driven wiring:
  ``business_timezone`` into ``AbandonService``, the
  ``assignment_import_*`` caps into the importer,
  ``max_upload_bytes_default`` into ``TaskService``; the abandon limit is
  store-backed — the audited ABANDON_DAILY_LIMIT row over
  ``Settings.daily_abandon_limit`` (G7 row-over-seed, PR #5 final review
  fix B). The rating summary port is the community module's
  TaskRating-backed adapter (plan 06 task 9's wiring), constructed per
  request over that request's session.
"""

from __future__ import annotations

import uuid
from functools import lru_cache
from typing import Annotated

import redis.asyncio as aioredis
from fastapi import APIRouter, Depends, FastAPI, Query, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import Request as StarletteRequest

from app.core.clock import Clock
from app.core.config import Settings, get_settings
from app.core.error_codes import ErrorCode
from app.core.errors import BusinessError, error_envelope
from app.core.observability import REQUEST_ID_HEADER
from app.db.session import get_db_session
from app.integrations.rate_limit import (
    RATE_LIMIT_RULES,
    RateLimiter,
    RateLimitExceededError,
    RedisFixedWindowLimiter,
)
from app.modules.audit.context import AuditContext
from app.modules.community.adapters import CommunityRatingSummaryAdapter
from app.modules.identity.admin_router import require_management_network_from_store
from app.modules.identity.dependencies import (
    get_business_clock,
    require_active_actor,
    require_admin_actor,
    require_approved_student_actor,
    require_staff_management_actor,
)
from app.modules.identity.directory import SqlAlchemyUserDirectory
from app.modules.identity.events import (
    Actor,
    DomainEventPublisher,
    LoggingEventPublisher,
)
from app.modules.notifications.port import NotificationPort
from app.modules.system.service import ABANDON_DAILY_LIMIT, SystemSettingService
from app.modules.tasks import platform_registry
from app.modules.tasks.abandon_service import AbandonService, SystemDailyAbandonLimit
from app.modules.tasks.claim_service import ClaimService
from app.modules.tasks.collaborator_service import TaskCollaboratorService
from app.modules.tasks.commands import CreateTask, UpdateTask
from app.modules.tasks.importer import AssignmentImportService, read_import_body
from app.modules.tasks.models import Task
from app.modules.tasks.query_service import (
    RatingSummaryPort,
    TaskQueryService,
)
from app.modules.tasks.schemas import PublishedTaskDetail
from app.modules.tasks.service import TaskService
from app.modules.tasks.transport_schemas import (
    ClaimRequest,
    ClaimResponse,
    CollaboratorAddRequest,
    CollaboratorCandidateResponse,
    CollaboratorCandidatesResponse,
    CollaboratorResponse,
    ImportConfirmRequest,
    ImportConfirmResponse,
    ImportPreviewResponse,
    MyClaimResponse,
    MyClaimsResponse,
    PlatformAdminPublic,
    PlatformCreateRequest,
    PlatformPatchRequest,
    PlatformPublic,
    TaskCardResponse,
    TaskCreateRequest,
    TaskDetailResponse,
    TaskListResponse,
    TaskStatisticsResponse,
    TaskTransitionResponse,
    TaskUpdateRequest,
    TeacherTaskListItemResponse,
    TeacherTaskListResponse,
    TeacherTaskResponse,
)

# --- pagination bounds (the documented offset choice) ----------------------------

DEFAULT_PAGE_LIMIT = 20
MAX_PAGE_LIMIT = 50

# --- typed-exception -> envelope mapping ------------------------------------------


def register_tasks_exception_handlers(app: FastAPI) -> None:
    """Attach the one non-BusinessError envelope handler this module can
    raise (the endpoint limiter's), through the same envelope builder as
    ``core.errors``.

    Every tasks-module typed exception already subclasses
    ``BusinessError`` with its frozen code/status (see the module
    docstring table), so the core handler renders them unchanged. The
    identity router registers an equivalent ``RateLimitExceededError``
    handler; re-registering here keeps this module self-contained —
    last-writer-wins between two identical renders.
    """

    async def render_rate_limited(
        request: StarletteRequest, exc: Exception
    ) -> JSONResponse:
        request_id = getattr(request.state, "request_id", None)
        headers = {REQUEST_ID_HEADER: request_id} if request_id else None
        return JSONResponse(
            status_code=429,
            content=error_envelope(ErrorCode.RATE_LIMITED, str(exc), None, request_id),
            headers=headers,
        )

    app.add_exception_handler(RateLimitExceededError, render_rate_limited)


# --- provider dependencies (module composition root) ------------------------------


@lru_cache
def get_tasks_redis() -> aioredis.Redis:
    """Process-wide Redis client for import preview tokens.

    ``decode_responses=True`` keeps replies as ``str`` (the importer
    JSON-decodes anyway); tests override this dependency to point at the
    flushed test database — a direct call inside a provider would dodge
    ``dependency_overrides``, which is the seam integration tests use.
    """
    return aioredis.from_url(get_settings().redis_url, decode_responses=True)


RedisDep = Annotated[aioredis.Redis, Depends(get_tasks_redis)]
ClockDep = Annotated[Clock, Depends(get_business_clock)]
AppSettings = Annotated[Settings, Depends(get_settings)]


def get_rate_limiter(clock: ClockDep, redis: RedisDep) -> RateLimiter:
    return RedisFixedWindowLimiter(redis=redis, clock=clock)


def get_event_publisher() -> DomainEventPublisher:
    """Interim adapter; the audit/outbox module wires persistent dispatch
    (see the outbox contract in docs/architecture/interfaces.md)."""
    return LoggingEventPublisher()


def get_rating_summary_port(
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> RatingSummaryPort:
    """The community module's TaskRating-backed adapter (plan 06 task 7
    built it, task 9 wires it in): one per request, over that request's
    session, so the task surfaces read exactly the aggregate the rating
    service commits."""
    return CommunityRatingSummaryAdapter(db)


def get_task_service(clock: ClockDep, settings: AppSettings) -> TaskService:
    return TaskService(clock=clock, max_upload_bytes=settings.max_upload_bytes_default)


def get_claim_service(clock: ClockDep) -> ClaimService:
    # max_active_claims stays at the spec §8.2 default of 3.
    # The notification recorder is the plan 07 T5/T8 production carry:
    # NotificationPort joins the claim transaction so deadline-reminder
    # intent commits with the claim or not at all (the outbox rule).
    # THE SAME clock instance stamps claimed_at and the reminder
    # scheduling instants — one request, one business-time source —
    # and the import lives at this composition root, the one layer
    # allowed to see both modules (notifications -> identity only).
    return ClaimService(
        clock=clock,
        notification_recorder=NotificationPort(clock=clock),
    )


async def get_abandon_service(
    clock: ClockDep,
    settings: AppSettings,
    events: Annotated[DomainEventPublisher, Depends(get_event_publisher)],
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> AbandonService:
    """The production limit binding (PR #5 final review fix B): the
    audited ``system_settings`` ABANDON_DAILY_LIMIT row is read ONCE per
    request on the request's own session, and the provider applies the
    row-over-seed priority and the wiring-time validation — the rule
    lives in the provider family, this composition only fetches the
    value (the ``SystemAcademicTermProvider`` pattern in points/router).

    G7: the row is the FACT, ``Settings.daily_abandon_limit`` (env
    DAILY_ABANDON_LIMIT, spec §8.5 default of 2) the INITIAL SEED. The
    storage read goes through the system module's service (the arrow
    points IN, the audit-module discipline: this composition root is
    the layer allowed to see both modules)."""
    configured = await SystemSettingService().get(db, ABANDON_DAILY_LIMIT)
    return AbandonService(
        clock=clock,
        business_timezone=settings.business_timezone,
        events=events,
        daily_abandon_limit=SystemDailyAbandonLimit(
            configured, settings.daily_abandon_limit
        ),
    )


def get_import_service(
    redis: RedisDep, clock: ClockDep, settings: AppSettings
) -> AssignmentImportService:
    return AssignmentImportService(
        redis=redis,
        clock=clock,
        max_file_bytes=settings.assignment_import_max_file_bytes,
        max_rows=settings.assignment_import_max_rows,
        keyword_max_length=settings.assignment_import_keyword_max_length,
        preview_ttl_seconds=settings.assignment_import_preview_ttl_seconds,
    )


def get_collaborator_service() -> TaskCollaboratorService:
    return TaskCollaboratorService(user_directory=SqlAlchemyUserDirectory())


def get_user_directory() -> SqlAlchemyUserDirectory:
    return SqlAlchemyUserDirectory()


#: Hard cap on collaborator-candidate results (picker-sized, not a dump).
COLLABORATOR_CANDIDATE_LIMIT = 20


def get_task_query_service() -> TaskQueryService:
    return TaskQueryService()


DbSession = Annotated[AsyncSession, Depends(get_db_session)]
ActiveActor = Annotated[Actor, Depends(require_active_actor)]

StudentActor = Annotated[Actor, Depends(require_approved_student_actor)]
StaffActor = Annotated[Actor, Depends(require_staff_management_actor)]
LimiterDep = Annotated[RateLimiter, Depends(get_rate_limiter)]
RatingPortDep = Annotated[RatingSummaryPort, Depends(get_rating_summary_port)]
TaskServiceDep = Annotated[TaskService, Depends(get_task_service)]
ClaimServiceDep = Annotated[ClaimService, Depends(get_claim_service)]
AbandonServiceDep = Annotated[AbandonService, Depends(get_abandon_service)]
ImportServiceDep = Annotated[AssignmentImportService, Depends(get_import_service)]
CollaboratorServiceDep = Annotated[
    TaskCollaboratorService, Depends(get_collaborator_service)
]
UserDirectoryDep = Annotated[SqlAlchemyUserDirectory, Depends(get_user_directory)]
QueryServiceDep = Annotated[TaskQueryService, Depends(get_task_query_service)]

PageLimit = Annotated[int, Query(ge=1, le=MAX_PAGE_LIMIT)]
PageOffset = Annotated[int, Query(ge=0)]


async def _enforce_rate_limit(
    limiter: RateLimiter, bucket: str, identifier: str
) -> None:
    rule = RATE_LIMIT_RULES[bucket]
    await limiter.check(
        bucket=rule.bucket,
        identifier=identifier,
        limit=rule.limit,
        window_seconds=rule.window_seconds,
    )


# --- student surfaces (spec §28, §42) -----------------------------------------------

router = APIRouter()


@router.get("/platforms", response_model=list[PlatformPublic])
async def list_platforms(
    actor: Annotated[Actor, Depends(require_active_actor)],
    db: DbSession,
) -> list[PlatformPublic]:
    """The platform dictionary (V1.1 spec 2026-10-16 §3): every ACTIVE
    role may read it; enabled entries only, ordered for the student
    picker. This is the surface the claim button and task cards render
    display_name from."""
    rows = await platform_registry.list_enabled(db)
    return [
        PlatformPublic(
            code=row.code, display_name=row.display_name, sort_order=row.sort_order
        )
        for row in rows
    ]


@router.get(
    "/admin/platforms",
    response_model=list[PlatformAdminPublic],
    dependencies=[Depends(require_management_network_from_store)],
)
async def list_admin_platforms(
    actor: Annotated[Actor, Depends(require_admin_actor)],
    db: DbSession,
) -> list[PlatformAdminPublic]:
    """The console list: every row including disabled ones."""
    rows = await platform_registry.list_all(db)
    return [
        PlatformAdminPublic(
            code=row.code,
            display_name=row.display_name,
            sort_order=row.sort_order,
            enabled=row.enabled,
            created_at=row.created_at,
        )
        for row in rows
    ]


@router.post(
    "/admin/platforms",
    response_model=PlatformAdminPublic,
    status_code=201,
    dependencies=[Depends(require_management_network_from_store)],
)
async def create_platform(
    body: PlatformCreateRequest,
    request: Request,
    actor: Annotated[Actor, Depends(require_admin_actor)],
    db: DbSession,
) -> PlatformAdminPublic:
    """Register a platform (spec §3): code+display_name+sort_order; the
    code is immutable after this. PLATFORM_CREATED rides the same
    transaction."""
    platform = await platform_registry.create_platform(
        db,
        actor=actor,
        code=body.code,
        display_name=body.display_name,
        sort_order=body.sort_order,
        audit_context=AuditContext.from_request(request),
    )
    return PlatformAdminPublic(
        code=platform.code,
        display_name=platform.display_name,
        sort_order=platform.sort_order,
        enabled=platform.enabled,
        created_at=platform.created_at,
    )


@router.patch(
    "/admin/platforms/{code}",
    response_model=PlatformAdminPublic,
    dependencies=[Depends(require_management_network_from_store)],
)
async def patch_platform(
    code: str,
    body: PlatformPatchRequest,
    request: Request,
    actor: Annotated[Actor, Depends(require_admin_actor)],
    db: DbSession,
) -> PlatformAdminPublic:
    """Patch display_name/sort_order/enabled (spec §3); the code in the
    path names the row and is never writable. PLATFORM_UPDATED carries
    the before/after snapshot."""
    platform = await platform_registry.update_platform(
        db,
        actor=actor,
        code=code,
        display_name=body.display_name,
        sort_order=body.sort_order,
        enabled=body.enabled,
        audit_context=AuditContext.from_request(request),
    )
    return PlatformAdminPublic(
        code=platform.code,
        display_name=platform.display_name,
        sort_order=platform.sort_order,
        enabled=platform.enabled,
        created_at=platform.created_at,
    )


@router.get("/tasks", response_model=TaskListResponse)
async def list_tasks(
    actor: ActiveActor,
    db: DbSession,
    queries: QueryServiceDep,
    ratings: RatingPortDep,
    limit: PageLimit = DEFAULT_PAGE_LIMIT,
    offset: PageOffset = 0,
) -> TaskListResponse:
    """One offset page of PUBLISHED task cards (spec §42): counts and card
    facts only — the Assignment list never rides along."""
    cards, total = await queries.list_published_tasks(
        db, rating_port=ratings, limit=limit, offset=offset
    )
    return TaskListResponse(
        items=[TaskCardResponse.from_view(card) for card in cards],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/tasks/{task_id}/submission-template")
async def download_submission_template(
    task_id: uuid.UUID,
    actor: ActiveActor,
    db: DbSession,
) -> Response:
    """The CSV submission template (V1.1 spec §5): header-only, BOM
    first, columns in the schema's declared order (required then
    optional) — a student's filled-in file passes the validator's header
    check on the first try. CSV-family tasks only; any other family
    (document tasks carry no schema by §10.1) answers the typed 404.
    Browsing-grade: every ACTIVE role may download it."""
    from fastapi.responses import Response as _Response

    task = await db.get(Task, task_id)
    if task is None or "CSV" not in (task.allowed_file_types or []):
        raise BusinessError(
            ErrorCode.NOT_FOUND, "该任务不提供 CSV 模板", status_code=404
        )
    raw_schema = task.submission_schema or {}
    columns = list(raw_schema.get("required_columns") or [])
    columns += list(raw_schema.get("optional_columns") or [])
    header = ",".join(str(column["name"]) for column in columns)
    # utf-8-sig writes the BOM Excel needs to decode CJK headers; the
    # trailing \r\n is the RFC 4180 record terminator.
    body = ("\ufeff" + header + "\r\n").encode("utf-8")
    return _Response(
        content=body,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="template.csv"'},
    )


@router.get("/tasks/{task_id}", response_model=TaskDetailResponse)
async def get_task(
    task_id: uuid.UUID,
    actor: ActiveActor,
    db: DbSession,
    queries: QueryServiceDep,
    ratings: RatingPortDep,
) -> TaskDetailResponse:
    """Published detail + the viewer's own non-terminal claim, if any."""
    detail: PublishedTaskDetail = await queries.get_published_task(
        db, task_id=task_id, viewer_id=actor.user_id, rating_port=ratings
    )
    return TaskDetailResponse.from_view(detail)


@router.post("/tasks/{task_id}/claim", response_model=ClaimResponse, status_code=201)
async def claim_task(
    task_id: uuid.UUID,
    actor: StudentActor,
    db: DbSession,
    claims: ClaimServiceDep,
    queries: QueryServiceDep,
    limiter: LimiterDep,
    body: ClaimRequest | None = None,
) -> ClaimResponse:
    """Claim one random AVAILABLE assignment (spec §8.3) — a Student
    capability (spec §4.1); staff roles are refused at the guard.

    ``ClaimRequest`` is fieldless and forbids extras: the caller cannot
    name an assignment — the server picks randomly under lock. The
    response is owner-scoped and names the assigned unit's
    platform/keyword (the only student surface that ever does).
    """
    await _enforce_rate_limit(limiter, "tasks:claim", str(actor.user_id))
    claim = await claims.claim_random_assignment(db, actor.user_id, task_id)
    view = await queries.claim_view(db, claim)
    return ClaimResponse.from_view(view)


@router.get("/me/claims", response_model=MyClaimsResponse)
async def list_my_claims(
    actor: StudentActor,
    db: DbSession,
    queries: QueryServiceDep,
    limit: PageLimit = DEFAULT_PAGE_LIMIT,
    offset: PageOffset = 0,
) -> MyClaimsResponse:
    """The actor's own claim history, newest first; assignment
    platform/keyword are visible here because every row is the owner's.
    A Student surface by policy (spec §4.1): staff never own claims, and
    the 403 pins that boundary instead of serving an empty list."""
    views, total = await queries.list_own_claims(
        db, user_id=actor.user_id, limit=limit, offset=offset
    )
    return MyClaimsResponse(
        items=[MyClaimResponse.from_view(view) for view in views],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post("/claims/{claim_id}/abandon", response_model=ClaimResponse)
async def abandon_claim(
    claim_id: uuid.UUID,
    actor: StudentActor,
    db: DbSession,
    abandons: AbandonServiceDep,
    queries: QueryServiceDep,
    limiter: LimiterDep,
) -> ClaimResponse:
    """Abandon the actor's own claim and release its assignment (spec
    §8.5) — a Student capability (spec §4.1); replaying a successful
    abandon returns the same terminal row."""
    await _enforce_rate_limit(limiter, "claims:abandon", str(actor.user_id))
    claim = await abandons.abandon_claim(db, actor.user_id, claim_id)
    view = await queries.claim_view(db, claim)
    return ClaimResponse.from_view(view)


# --- teacher surfaces (spec §28, §41) -----------------------------------------------


@router.get("/teacher/tasks", response_model=TeacherTaskListResponse)
async def list_teacher_tasks(
    actor: StaffActor,
    db: DbSession,
    queries: QueryServiceDep,
    limit: PageLimit = DEFAULT_PAGE_LIMIT,
    offset: PageOffset = 0,
) -> TeacherTaskListResponse:
    """The workbench Task list (spec §41): the actor's own tasks plus the
    ones they collaborate on, every status including DRAFT, offset-
    paginated. Card-level facts only — contract fields ride the detail."""
    items, total = await queries.list_teacher_tasks(
        db, actor, limit=limit, offset=offset
    )
    return TeacherTaskListResponse(
        items=[TeacherTaskListItemResponse.from_view(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/teacher/tasks/{task_id}", response_model=TeacherTaskResponse)
async def get_teacher_task(
    task_id: uuid.UUID,
    actor: StaffActor,
    db: DbSession,
    queries: QueryServiceDep,
) -> TeacherTaskResponse:
    """The full workbench detail of one task (spec §41): everything the
    owner configured, contract fields included, DRAFT readable (unlike
    the student surface). Owner, any collaborator, or Admin."""
    task = await queries.get_teacher_task(db, actor, task_id)
    return TeacherTaskResponse.from_domain(task)


@router.post("/teacher/tasks", response_model=TeacherTaskResponse, status_code=201)
async def create_task(
    body: TaskCreateRequest,
    actor: StaffActor,
    db: DbSession,
    tasks: TaskServiceDep,
) -> TeacherTaskResponse:
    """Create a DRAFT task owned by the actor (spec §6)."""
    task = await tasks.create_task(
        db,
        actor,
        CreateTask(
            title=body.title,
            description=body.description,
            base_reward_points=body.base_reward_points,
            deadline_mode=body.deadline_mode,
            allowed_file_types=body.allowed_file_types,
            max_file_size_bytes=body.max_file_size_bytes,
            task_type=body.task_type,
            rarity=body.rarity,
            fixed_deadline_at=body.fixed_deadline_at,
            duration_minutes=body.duration_minutes,
            claim_cutoff_minutes=body.claim_cutoff_minutes,
            submission_schema=body.submission_schema,
            submission_schema_version=body.submission_schema_version,
            target_count=body.target_count,
            notify_24h=body.notify_24h,
            notify_4h=body.notify_4h,
            notification_channels=body.notification_channels,
        ),
    )
    # created_at / retention_policy are server defaults the INSERT did not
    # return; load them before serializing (async attribute access on an
    # unloaded column would otherwise try to lazy-load and fail).
    await db.refresh(task)
    return TeacherTaskResponse.from_domain(task)


@router.patch("/teacher/tasks/{task_id}", response_model=TeacherTaskResponse)
async def update_task(
    task_id: uuid.UUID,
    body: TaskUpdateRequest,
    actor: StaffActor,
    db: DbSession,
    tasks: TaskServiceDep,
) -> TeacherTaskResponse:
    """Partial edit under the V1 edit rule (spec §6.2); ownership and the
    field-split are service concerns."""
    task = await tasks.update_task(db, actor, task_id, UpdateTask(**body.model_dump()))
    return TeacherTaskResponse.from_domain(task)


def _transition_response(service: TaskService, task: Task) -> TaskTransitionResponse:
    """Normalize a lifecycle verb's outcome: the landing
    status plus the claim verdict the claim side itself enforces."""
    return TaskTransitionResponse(
        task_id=task.id,
        status=task.status,
        claimable=service.is_claimable(task),
        published_at=task.published_at,
        closed_at=task.closed_at,
    )


@router.post("/teacher/tasks/{task_id}/publish", response_model=TaskTransitionResponse)
async def publish_task(
    task_id: uuid.UUID,
    actor: StaffActor,
    db: DbSession,
    tasks: TaskServiceDep,
) -> TaskTransitionResponse:
    result = await tasks.publish_task(db, actor, task_id)
    return TaskTransitionResponse(
        task_id=result.task_id,
        status=result.status.value,
        claimable=result.claimable,
        published_at=result.published_at,
        closed_at=None,
    )


@router.post("/teacher/tasks/{task_id}/pause", response_model=TaskTransitionResponse)
async def pause_task(
    task_id: uuid.UUID,
    actor: StaffActor,
    db: DbSession,
    tasks: TaskServiceDep,
) -> TaskTransitionResponse:
    task = await tasks.pause_task(db, actor, task_id)
    return _transition_response(tasks, task)


@router.post("/teacher/tasks/{task_id}/resume", response_model=TaskTransitionResponse)
async def resume_task(
    task_id: uuid.UUID,
    actor: StaffActor,
    db: DbSession,
    tasks: TaskServiceDep,
) -> TaskTransitionResponse:
    task = await tasks.resume_task(db, actor, task_id)
    return _transition_response(tasks, task)


@router.post("/teacher/tasks/{task_id}/close", response_model=TaskTransitionResponse)
async def close_task(
    task_id: uuid.UUID,
    actor: StaffActor,
    db: DbSession,
    tasks: TaskServiceDep,
) -> TaskTransitionResponse:
    task = await tasks.close_task(db, actor, task_id)
    return _transition_response(tasks, task)


@router.post("/teacher/tasks/{task_id}/archive", response_model=TaskTransitionResponse)
async def archive_task(
    task_id: uuid.UUID,
    actor: StaffActor,
    db: DbSession,
    tasks: TaskServiceDep,
) -> TaskTransitionResponse:
    task = await tasks.archive_task(db, actor, task_id)
    return _transition_response(tasks, task)


@router.post(
    "/teacher/tasks/{task_id}/assignments/import/preview",
    response_model=ImportPreviewResponse,
)
async def preview_assignment_import(
    task_id: uuid.UUID,
    request: Request,
    actor: StaffActor,
    db: DbSession,
    imports: ImportServiceDep,
    limiter: LimiterDep,
    settings: AppSettings,
) -> ImportPreviewResponse:
    """Parse and pre-check an import upload (spec §7.1 steps 1-4).

    The file (CSV or XLSX) is the raw request body; the format is
    decided by content sniffing — never by the wire ``Content-Type``.
    Security round F2: the body is read streaming-bounded (reject the
    moment the running total crosses the import byte cap — no
    unbounded buffering before any check) and the route is rate
    limited like claim/abandon.
    """
    await _enforce_rate_limit(limiter, "tasks:import-preview", str(actor.user_id))
    data = await read_import_body(
        request.stream(), settings.assignment_import_max_file_bytes
    )
    preview = await imports.preview_assignments(db, actor, task_id, data)
    return ImportPreviewResponse.from_domain(preview)


@router.post(
    "/teacher/tasks/{task_id}/assignments/import/confirm",
    response_model=ImportConfirmResponse,
)
async def confirm_assignment_import(
    task_id: uuid.UUID,
    body: ImportConfirmRequest,
    actor: StaffActor,
    db: DbSession,
    imports: ImportServiceDep,
) -> ImportConfirmResponse:
    """Insert exactly the previewed rows in one transaction (spec §7.1
    steps 5-6), consuming the single-use preview token."""
    result = await imports.confirm_assignments(db, actor, task_id, body.preview_token)
    return ImportConfirmResponse(task_id=result.task_id, inserted=result.inserted)


@router.put(
    "/teacher/tasks/{task_id}/collaborators/{teacher_id}",
    response_model=CollaboratorResponse,
)
async def add_collaborator(
    task_id: uuid.UUID,
    teacher_id: uuid.UUID,
    body: CollaboratorAddRequest,
    actor: StaffActor,
    db: DbSession,
    collaborators: CollaboratorServiceDep,
) -> CollaboratorResponse:
    """Grant a capability set on the task to a Teacher (spec §4.2); the
    standing / grant-within-own-set / target-role rules are the service's."""
    row = await collaborators.add_collaborator(
        db, actor, task_id, teacher_id, body.permissions
    )
    return CollaboratorResponse(
        task_id=row.task_id, teacher_id=row.teacher_id, permissions=row.permissions
    )


@router.delete("/teacher/tasks/{task_id}/collaborators/{teacher_id}", status_code=204)
async def remove_collaborator(
    task_id: uuid.UUID,
    teacher_id: uuid.UUID,
    actor: StaffActor,
    db: DbSession,
    collaborators: CollaboratorServiceDep,
) -> None:
    await collaborators.remove_collaborator(db, actor, task_id, teacher_id)


@router.get(
    "/teacher/collaborator-candidates",
    response_model=CollaboratorCandidatesResponse,
)
async def list_collaborator_candidates(
    actor: StaffActor,
    db: DbSession,
    directory: UserDirectoryDep,
    q: Annotated[str, Query(max_length=100)] = "",
) -> CollaboratorCandidatesResponse:
    """Directory search for the task collaborator picker: ACTIVE Teacher
    accounts matching ``q`` across username/nickname/email, newest-free
    bounded to 20 rows with id/nickname/username only (no contact PII).

    Staff management gate (TEACHER/ADMIN + ACTIVE): teachers need this to
    find colleague ids without typing raw UUIDs; students are 403.
    """
    candidates = await directory.search_active_teachers(
        db, query=q, limit=COLLABORATOR_CANDIDATE_LIMIT
    )
    return CollaboratorCandidatesResponse(
        items=[
            CollaboratorCandidateResponse(
                id=candidate.user_id,
                nickname=candidate.nickname,
                username=candidate.username,
            )
            for candidate in candidates
        ]
    )


@router.get(
    "/teacher/tasks/{task_id}/statistics", response_model=TaskStatisticsResponse
)
async def get_task_statistics(
    task_id: uuid.UUID,
    actor: StaffActor,
    db: DbSession,
    queries: QueryServiceDep,
    ratings: RatingPortDep,
) -> TaskStatisticsResponse:
    """The workbench aggregate (spec §41): counts only, by construction."""
    statistics = await queries.get_task_statistics(db, actor, task_id, ratings)
    return TaskStatisticsResponse.from_domain(statistics)
