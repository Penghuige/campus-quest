# backend/app/modules/points/redemption_service.py
"""Reward redemption reservations: the double-spend/oversell core
(spec §16/§16.1/§16.2/§16.3; plan 05 task 4).

Design decisions:

- **Lock order: wallet row FIRST, then the RewardItem row** (both FOR
  UPDATE). The wallet lock serializes same-user requests — the §16.3
  double-spend race — and it is the SAME lock every ledger post takes
  (``LedgerService.locked_or_created_wallet``), so a request also
  serializes against concurrent grants/reversals that move the balance
  it is about to check. The item lock serializes stock: occupancy is
  derived (COUNT of the item's redemptions in an occupying status —
  there is deliberately no counter, models.py), so the count is only
  sound inside the lock that serializes check-and-insert. Two requests
  for different items dead-lock-free: each holds its own user's wallet
  before touching any item, and cross-user orders never cycle because
  a transaction locks at most one wallet.
- **Spendability is recomputed under the wallet lock.**
  ``get_spendable_points`` is the lock-free advisory read (T2); the
  request path re-derives ``available - SUM(ACTIVE reservations)``
  while holding the wallet row, where the reservation sum is stable —
  every reservation lifecycle transition (creation, CONSUME, RELEASE)
  happens under that same lock. THIS gate is spec §31.12's entire
  enforcement since migration 0012 (task 5's overdraft ruling): the
  wallet's ``available_points >= 0`` CHECK is gone because a reversal
  of already-spent points legitimately overdrafts the projection, so
  redemption must never rely on the database refusing a negative
  balance — it refuses first, under the lock, with the friendly typed
  error.
- **Approve/reject lock redemption -> wallet -> reservation.** The
  redemption row lock serializes the lifecycle; the wallet lock (taken
  AFTER the redemption row) keeps the reservation-sum discipline
  above. No cycle against ``request`` (wallet -> item): request never
  locks an existing redemption row, and the decision paths never lock
  a RewardItem row.
- **Term keys are snapshots, never calendar guesses** (spec §16.1).
  ``AcademicTermProvider.current_term_key()`` is validated (non-blank,
  <= column width) at read time; an unusable key fails the request
  with the typed ``AcademicTermConfigurationError`` — a configuration
  failure, not a user input error, so it is a loud RuntimeError-shaped
  500 (the rbac-unwired precedent) rather than a §29 business code.
  V1's provider is the constructor-arg ``StaticAcademicTermProvider``;
  Plan 08 swaps in the audited CURRENT_ACADEMIC_TERM system setting.
- **Error codes reuse the frozen registry** (interfaces.md): the three
  redemption conflicts (INSUFFICIENT_POINTS / REWARD_OUT_OF_STOCK /
  REDEMPTION_LIMIT_REACHED, 409), NOT_FOUND for missing rows,
  PERMISSION_DENIED for the staff guard, VALIDATION_ERROR for the
  shape/state gates (disabled item, closed window, blank reject
  reason, non-reviewable states). No new code was needed.
- **The review guard is Admin OR a grant-holding Teacher — scoped
  delegation LANDED (Plan 08 T4).** The PR #2 hardening ruling held the
  decisions to Admin-only until a delegation model existed; the
  ``reward_review_grants`` table (migration 0021) is that model. Admin
  reviews globally (spec §4.3); an ACTIVE TEACHER holding a live
  ``REWARD_REVIEW`` grant may decide and queue-read too — the read was
  widened with the writes by the same ruling's read/write-consistency
  clause (the queue exposes every requester's identity, so it can never
  be broader than the decisions). The grant check is one uncached SQL
  read per request, so an Admin revocation takes effect on the VERY
  NEXT call. Scope is V1-GLOBAL by the data model: a RewardRedemption
  carries no course/task dimension to scope a grant by (the plan's
  per-course wording has no join key; refining it is an owner ruling,
  G13) — recorded in admin_service.py's module docstring. Enforced at
  BOTH the transport guard (``require_reward_review_actor``, points
  router) and this service gate (the community hard-hide precedent: a
  wiring slip cannot widen the surface).
- **Transaction ownership (backend-engineering §5).** Each use case
  commits exactly once on success; typed rejections raised while
  holding locks roll back FIRST (releasing the locks promptly, writing
  nothing), with attribute values captured before the rollback
  expires the ORM instances — the review-service discipline. The
  ledger write inside approve joins THIS transaction through
  ``LedgerService.post_entry`` (flush-only), which is what makes
  "release reservation + post entry + status flip" one unit.
- **Every applied decision writes one durable audit row (G12; PR #2
  hardening P0-5).** approve/reject/fulfill append a
  ``REDEMPTION_APPROVE``/``_REJECT``/``_FULFILL`` row to ``audit_logs``
  through the flush-only ``AuditLogWriter`` INSIDE the decision
  transaction — decision, ledger/reservation effects, notification
  intent, and audit trace commit together or not at all. The reject
  reason rides the audit row (and, since pts-F1, the redemption row
  itself). Idempotent replays write NOTHING: the replay changes no
  state, and the first application's audit row already records the
  decision.
- **Idempotency.** Approve on APPROVED / reject on REJECTED / fulfill
  on FULFILLED return the existing row untouched (the read-only
  transaction still commits to release the row lock); the other
  terminal states are typed 409 rejections — a terminal redemption is
  never resurrected. The UNIQUE(source_type, source_id, ledger_type)
  triple over the redemption id is the database backstop should two
  approvals ever race past the row lock.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime
from enum import Enum
from typing import Any, Final, Protocol, cast
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import Clock
from app.core.config import Settings
from app.core.error_codes import ErrorCode
from app.core.errors import BusinessError
from app.core.rbac import is_admin, role_value
from app.modules.audit.context import AuditContext
from app.modules.audit.service import AuditLogWriter
from app.modules.identity.enums import Role
from app.modules.identity.events import Actor
from app.modules.points.enums import LedgerType, RedemptionStatus, ReservationStatus
from app.modules.points.ledger_service import LedgerService, PostLedgerEntry
from app.modules.points.models import (
    PointReservation,
    RewardItem,
    RewardRedemption,
    RewardReviewGrant,
)

__all__ = [
    "AcademicTermConfigurationError",
    "AcademicTermProvider",
    "InsufficientPointsError",
    "NotificationEventRecorder",
    "REDEMPTION_APPROVE",
    "REDEMPTION_FULFILL",
    "REDEMPTION_REJECT",
    "REWARD_REVIEW_CAPABILITY",
    "RedemptionLimitReachedError",
    "RedemptionNotFulfillableError",
    "RedemptionNotReviewableError",
    "RedemptionPermissionDeniedError",
    "RedemptionRejectReasonRequiredError",
    "RedemptionService",
    "RedemptionWindowClosedError",
    "RewardItemDisabledError",
    "RewardItemNotFoundError",
    "RewardOutOfStockError",
    "RewardRedemptionNotFoundError",
    "SettingsAcademicTermProvider",
    "StaticAcademicTermProvider",
    "SystemAcademicTermProvider",
    "has_reward_review_grant",
    "window_open",
]

# Audit action names (the STAFF_INVITATION_CREATED family; G12 durable
# audit, PR #2 hardening P0-5): one row per APPLIED decision, written
# inside the decision transaction (see the module docstring).
REDEMPTION_APPROVE = "REDEMPTION_APPROVE"
REDEMPTION_REJECT = "REDEMPTION_REJECT"
REDEMPTION_FULFILL = "REDEMPTION_FULFILL"

# The audit target vocabulary for redemption decisions: the
# redemption row itself (target_id = its UUID as text).
_AUDIT_TARGET_TYPE = "reward_redemption"

# The §16.1 occupancy member set: exactly the statuses that hold one
# stock unit and one per-term quota slot (spec §16.1; models.py ruling).
# REJECTED is the only status outside it — the flip alone releases both.
_OCCUPYING_STATUSES: Final[tuple[str, ...]] = (
    RedemptionStatus.REQUESTED.value,
    RedemptionStatus.UNDER_REVIEW.value,
    RedemptionStatus.APPROVED.value,
    RedemptionStatus.FULFILLED.value,
)

# Polymorphic source vocabulary (models.py): a redemption consumption
# entry's source is the redemption itself — the idempotency triple.
_REDEMPTION_SOURCE: Final[str] = "REWARD_REDEMPTION"

# RewardRedemption.term_key column width (models.py): a longer key is a
# configuration failure, not a truncation candidate.
_TERM_KEY_MAX_LENGTH: Final[int] = 64

_PERMISSION_DENIED_MESSAGE = "只有管理员或获得兑换审阅授权的教师可以审核与发放兑换"

# The one capability a reward_review_grants row may carry (models.py's
# closed CHECK vocabulary). The lifecycle lives in admin_service
# (grant/revoke); THIS module owns the reviewer predicate the review
# guard consumes, so the constant is defined beside its consumer and
# admin_service imports it from here — one definition, no cycle.
REWARD_REVIEW_CAPABILITY = "REWARD_REVIEW"


async def has_reward_review_grant(db: AsyncSession, teacher_id: UUID) -> bool:
    """Whether a LIVE REWARD_REVIEW grant row exists for the account.

    One uncached SQL read on the caller's session — no cache, no TTL —
    which is what makes Admin revocation effective on the very next
    request (the read/write-consistency clause of the delegation
    ruling). The guard composes this with the role check itself; a
    grant row alone never admits a non-TEACHER actor."""
    grant = await db.scalar(
        select(RewardReviewGrant.teacher_id).where(
            RewardReviewGrant.teacher_id == teacher_id,
            RewardReviewGrant.capability == REWARD_REVIEW_CAPABILITY,
        )
    )
    return grant is not None


# --- the academic-term port -----------------------------------------------------------


class AcademicTermProvider(Protocol):
    """The current admin-configured academic term key (spec §16.1).

    Sync and side-effect free: the key is configuration state, read
    once per request and snapshotted onto the Redemption. Plan 08
    binds the production implementation to the audited
    CURRENT_ACADEMIC_TERM system setting.
    """

    def current_term_key(self) -> str: ...


class AcademicTermConfigurationError(RuntimeError):
    """CURRENT_ACADEMIC_TERM is unusable (blank or over the column
    width). A deployment/configuration failure, not user input: the
    request fails loudly (500 through the generic handler, the
    rbac-unwired precedent) instead of guessing a calendar term
    (spec §16.1 MUST; plan 05 task 4)."""


def _validated_term_key(term_key: str) -> str:
    """The stripped term key, or the typed configuration error."""
    stripped = term_key.strip() if isinstance(term_key, str) else ""
    if not stripped or len(stripped) > _TERM_KEY_MAX_LENGTH:
        raise AcademicTermConfigurationError(
            f"当前学期配置无效（长度需在 1-{_TERM_KEY_MAX_LENGTH} 字符内），"
            "请联系管理员检查系统设置"
        )
    return stripped


class StaticAcademicTermProvider:
    """V1 ``AcademicTermProvider``: one fixed term key from the
    constructor (no audited setting exists yet — plan 05 task 4
    ruling; Plan 08 wires the setting-backed provider). An unusable
    key is rejected at construction, so a misconfigured deployment
    fails at wiring time rather than at the first redemption."""

    def __init__(self, term_key: str) -> None:
        self._term_key = _validated_term_key(term_key)

    def current_term_key(self) -> str:
        return self._term_key


class SettingsAcademicTermProvider:
    """Settings-driven ``AcademicTermProvider`` (PR #2 hardening slice
    of plan 08's term configuration): reads ``Settings
    .current_academic_term`` — the dev default is "2026-fall", and a
    deployment turns the term with the CURRENT_ACADEMIC_TERM env var
    until Plan 08 replaces the field with the audited, admin-configurable
    system setting. An unusable key is rejected at construction (the
    StaticAcademicTermProvider wiring-time ruling), so a misconfigured
    deployment fails when the provider is built, not at the first
    redemption. The snapshot semantics are unchanged: a redemption keeps
    the term it was created under even after the setting moves on.

    Superseded as the production binding by
    ``SystemAcademicTermProvider`` (PR #2 hardening step 8); kept
    exported because it remains the env-seed semantics seed tests pin
    (tests/unit/points/test_academic_term_provider.py)."""

    def __init__(self, settings: Settings) -> None:
        self._term_key = _validated_term_key(settings.current_academic_term)

    def current_term_key(self) -> str:
        return self._term_key


class SystemAcademicTermProvider:
    """The production ``AcademicTermProvider`` (PR #2 hardening step 8:
    the audited, admin-configurable CURRENT_ACADEMIC_TERM).

    Priority — G7: the ``system_settings`` CURRENT_ACADEMIC_TERM row is
    the FACT; ``Settings.current_academic_term`` (the
    CURRENT_ACADEMIC_TERM env var, dev default "2026-fall") is only the
    INITIAL SEED a deployment boots with, never an override:

    1. row present -> the row's value (set through the audited admin
       settings API);
    2. no row -> the settings seed (first boot, before any admin has
       configured a term).

    A present-but-corrupt row (blank/over-width — unreachable through
    the API, which validates, so only direct database edits get there)
    fails LOUDLY at construction instead of silently falling back to
    the seed: masking a corrupted setting would quietly move every new
    redemption to a stale term (the same fail-closed ruling as the
    wiring-time validation below).

    The storage read is async but this protocol is sync and side-effect
    free — the key is configuration state read ONCE per request — so
    the composition root's dependency resolves the row and builds this
    provider with the answer (points/router.py); the priority and
    validation RULE lives here, in the provider family, so no
    composition root can get it wrong, and the admin settings GET
    resolves the effective term through this same class (the
    window_open one-rule ruling).

    Snapshot semantics are unchanged (spec §16.1): a redemption keeps
    the term it was created under even after the setting moves on."""

    def __init__(self, *, configured_term: str | None, fallback: Settings) -> None:
        chosen = (
            configured_term
            if configured_term is not None
            else fallback.current_academic_term
        )
        self._term_key = _validated_term_key(chosen)

    def current_term_key(self) -> str:
        return self._term_key


# --- typed exceptions (router-mapped) ------------------------------------------------


class RewardItemNotFoundError(BusinessError):
    """No RewardItem row for the id (the claim-service 404 shape)."""

    def __init__(self, reward_item_id: UUID) -> None:
        super().__init__(
            ErrorCode.NOT_FOUND,
            "兑换奖品不存在",
            status_code=404,
            details={"reward_item_id": str(reward_item_id)},
        )


class RewardRedemptionNotFoundError(BusinessError):
    """No RewardRedemption row for the id."""

    def __init__(self, redemption_id: UUID) -> None:
        super().__init__(
            ErrorCode.NOT_FOUND,
            "兑换申请不存在",
            status_code=404,
            details={"redemption_id": str(redemption_id)},
        )


class RewardItemDisabledError(BusinessError):
    """The item is switched off (spec §16.1: 检查 enabled)."""

    def __init__(self, reward_item_id: UUID) -> None:
        super().__init__(
            ErrorCode.VALIDATION_ERROR,
            "该奖品当前不可兑换",
            status_code=422,
            details={"reward_item_id": str(reward_item_id), "reason": "disabled"},
        )


class RedemptionWindowClosedError(BusinessError):
    """``now`` is outside the half-open window
    available_from <= now < available_until (spec §16.1)."""

    def __init__(
        self,
        reward_item_id: UUID,
        *,
        available_from: datetime | None,
        available_until: datetime | None,
    ) -> None:
        super().__init__(
            ErrorCode.VALIDATION_ERROR,
            "该奖品不在可兑换时间窗口内",
            status_code=422,
            details={
                "reward_item_id": str(reward_item_id),
                "reason": "window_closed",
                "available_from": available_from.isoformat()
                if available_from is not None
                else None,
                "available_until": available_until.isoformat()
                if available_until is not None
                else None,
            },
        )


class RewardOutOfStockError(BusinessError):
    """Derived occupancy already equals the configured stock (spec
    §16.1/§16.3: 有限库存防 oversell)."""

    def __init__(self, reward_item_id: UUID, stock: int) -> None:
        super().__init__(
            ErrorCode.REWARD_OUT_OF_STOCK,
            "该奖品库存不足",
            status_code=409,
            details={"reward_item_id": str(reward_item_id), "stock": stock},
        )


class RedemptionLimitReachedError(BusinessError):
    """The user hit per_user_term_limit for this item under the
    snapshotted term key (spec §16.1)."""

    def __init__(self, reward_item_id: UUID, limit: int, term_key: str) -> None:
        super().__init__(
            ErrorCode.REDEMPTION_LIMIT_REACHED,
            "已达到该奖品本学期的兑换上限",
            status_code=409,
            details={
                "reward_item_id": str(reward_item_id),
                "limit": limit,
                "term_key": term_key,
            },
        )


class InsufficientPointsError(BusinessError):
    """Spendable balance (available - ACTIVE reservations) cannot cover
    the cost (spec §16.1/§16.2/§16.3). The deciding comparison runs on
    the RAW spendable (a reward reversal can overdraft it negative),
    but the public detail clamps at 0 — user-facing surfaces never
    render a negative spendable (spec §15.1 display rule, PR #2
    closure review)."""

    def __init__(self, *, required: int, spendable: int) -> None:
        super().__init__(
            ErrorCode.INSUFFICIENT_POINTS,
            "可用积分不足",
            status_code=409,
            details={"required": required, "spendable": max(spendable, 0)},
        )


class RedemptionPermissionDeniedError(BusinessError):
    """The actor may not review redemptions: not ADMIN, and not a
    TEACHER holding a live REWARD_REVIEW grant (the scoped-delegation
    guard, Plan 08 T4 — see the module docstring)."""

    def __init__(self, actor_id: UUID, role: str | Enum) -> None:
        super().__init__(
            ErrorCode.PERMISSION_DENIED,
            _PERMISSION_DENIED_MESSAGE,
            status_code=403,
            details={"actor_id": str(actor_id), "role": role_value(role)},
        )


class RedemptionRejectReasonRequiredError(BusinessError):
    """A rejection without a non-blank reason (the §16.2 review
    context; blank is not a reason)."""

    def __init__(self, redemption_id: UUID) -> None:
        super().__init__(
            ErrorCode.VALIDATION_ERROR,
            "拒绝兑换申请必须填写原因",
            status_code=422,
            details={"redemption_id": str(redemption_id), "field": "reason"},
        )


class RedemptionNotReviewableError(BusinessError):
    """The redemption is in a terminal state this decision cannot be
    applied to (e.g. reject after approve, decide after fulfill) — no
    review action may resurrect a terminal redemption."""

    def __init__(self, redemption_id: UUID, status: str) -> None:
        super().__init__(
            ErrorCode.VALIDATION_ERROR,
            "该兑换申请已处于终态，无法执行该操作",
            status_code=409,
            details={"redemption_id": str(redemption_id), "status": status},
        )


class RedemptionNotFulfillableError(BusinessError):
    """Only an APPROVED redemption can be fulfilled (spec §16.2:
    approval and delivery are separate transitions, in that order)."""

    def __init__(self, redemption_id: UUID, status: str) -> None:
        super().__init__(
            ErrorCode.VALIDATION_ERROR,
            "只有已批准的兑换申请可以发放",
            status_code=409,
            details={"redemption_id": str(redemption_id), "status": status},
        )


# --- the notification seam (MERGE_CARRIES item 2; the claim-service pattern) --------


class NotificationEventRecorder(Protocol):
    """The duck-typed ``NotificationPort.record_event`` seam.

    points must not import the notifications module, so the redemption
    flow declares the callable it needs and the composition root (the
    points router) injects the concrete
    ``app.modules.notifications.port.NotificationPort``. Emission joins
    the caller's transaction (the outbox rule): the
    REWARD_REDEMPTION_* rows commit with the decision or not at all.
    """

    async def record_event(
        self,
        db: AsyncSession,
        event_key: str,
        event_type: str,
        user_id: UUID,
        payload: Mapping[str, Any],
        task_policy: Any = None,
    ) -> None: ...


def window_open(item: RewardItem, now: datetime) -> bool:
    """The half-open window available_from <= now < available_until;
    either bound NULL = unbounded in that direction (spec §16.1).

    Public since plan 05 task 8: the student rewards listing computes
    the same server-side verdict for display, and the verdict must be
    ONE rule — a listing that disagreed with the request gate would
    advertise an unredeemable item."""
    after_start = item.available_from is None or now >= item.available_from
    before_end = item.available_until is None or now < item.available_until
    return after_start and before_end


# --- the service ----------------------------------------------------------------------


class RedemptionService:
    """Owns the redemption lifecycle: atomic point/stock reservation
    (spec §16/§16.1/§16.3) and the review transitions (spec §16.2).

    ``clock`` is the only time source (backend-engineering §11);
    ``terms`` supplies the snapshotted term key; ``ledger`` defaults
    to a fresh ``LedgerService`` (stateless) and exists for tests and
    future wiring symmetry; ``notification_recorder`` (optional,
    default None; MERGE_CARRIES item 2) records the §25 redemption
    result events INSIDE the decision transactions (the outbox rule);
    ``audit`` defaults to a fresh ``AuditLogWriter`` — the flush-only
    durable-audit seam (G12). None means the default writer, never
    "no auditing": a wiring slip must not silently drop audit rows.
    """

    def __init__(
        self,
        *,
        clock: Clock,
        terms: AcademicTermProvider,
        ledger: LedgerService | None = None,
        notification_recorder: NotificationEventRecorder | None = None,
        audit: AuditLogWriter | None = None,
    ) -> None:
        self._clock = clock
        self._terms = terms
        self._ledger = ledger if ledger is not None else LedgerService()
        self._notification_recorder = notification_recorder
        self._audit = audit if audit is not None else AuditLogWriter()

    # -- request: the atomic reservation (§16.1 申请时 checklist) -------------------

    async def request_redemption(
        self,
        db: AsyncSession,
        user_id: UUID,
        reward_item_id: UUID,
    ) -> RewardRedemption:
        """Freeze the points and pre-occupy one stock unit atomically.

        Gates in order (spec §16.1): term key usable, item exists and
        enabled, window open, stock available, per-term quota open,
        spendable covers the cost — then the Redemption (REQUESTED,
        term/price snapshotted) and its ACTIVE PointReservation land
        in ONE transaction. Commits exactly once.
        """
        term_key = _validated_term_key(self._terms.current_term_key())

        # Lock order WHY: the wallet row first serializes same-user
        # requests (§16.3) against redemptions AND balance-moving
        # ledger posts; the item row second serializes stock for the
        # derived occupancy count below. See the module docstring for
        # the no-deadlock argument.
        wallet = await self._ledger.locked_or_created_wallet(db, user_id)
        item = await db.scalar(
            select(RewardItem)
            .where(RewardItem.id == reward_item_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if item is None:
            await db.rollback()  # release the wallet lock, write nothing
            raise RewardItemNotFoundError(reward_item_id)
        if not item.enabled:
            item_id = item.id
            await db.rollback()
            raise RewardItemDisabledError(item_id)

        # Sampled after every lock, before every consumer (the
        # review-service discipline): the window verdict belongs to
        # one instant.
        now = self._clock.now()
        if not window_open(item, now):
            item_id, available_from, available_until = (
                item.id,
                item.available_from,
                item.available_until,
            )
            await db.rollback()
            raise RedemptionWindowClosedError(
                item_id,
                available_from=available_from,
                available_until=available_until,
            )

        if item.stock is not None:
            occupancy = await db.scalar(
                select(func.count())
                .select_from(RewardRedemption)
                .where(
                    RewardRedemption.reward_item_id == item.id,
                    RewardRedemption.status.in_(_OCCUPYING_STATUSES),
                )
            )
            assert occupancy is not None
            if occupancy >= item.stock:
                item_id, stock = item.id, item.stock
                await db.rollback()
                raise RewardOutOfStockError(item_id, stock)

        if item.per_user_term_limit is not None:
            used = await db.scalar(
                select(func.count())
                .select_from(RewardRedemption)
                .where(
                    RewardRedemption.user_id == user_id,
                    RewardRedemption.reward_item_id == item.id,
                    RewardRedemption.term_key == term_key,
                    RewardRedemption.status.in_(_OCCUPYING_STATUSES),
                )
            )
            assert used is not None
            if used >= item.per_user_term_limit:
                item_id, limit = item.id, item.per_user_term_limit
                await db.rollback()
                raise RedemptionLimitReachedError(item_id, limit, term_key)

        # Spendability recomputed UNDER the wallet lock: get_spendable
        # is the advisory read (T2), this is the deciding one. The
        # ACTIVE sum is stable here — every reservation transition
        # holds this lock.
        frozen = await db.scalar(
            select(func.coalesce(func.sum(PointReservation.points), 0)).where(
                PointReservation.user_id == user_id,
                PointReservation.status == ReservationStatus.ACTIVE.value,
            )
        )
        assert frozen is not None
        spendable = wallet.available_points - int(frozen)
        if spendable < item.point_cost:
            required = item.point_cost
            await db.rollback()
            raise InsufficientPointsError(required=required, spendable=spendable)

        redemption = RewardRedemption(
            user_id=user_id,
            reward_item_id=item.id,
            status=RedemptionStatus.REQUESTED.value,
            term_key=term_key,
            points=item.point_cost,
        )
        db.add(redemption)
        await db.flush()  # server-generated id for the reservation's FK
        db.add(
            PointReservation(
                user_id=user_id,
                redemption_id=redemption.id,
                points=item.point_cost,
                status=ReservationStatus.ACTIVE.value,
            )
        )
        await db.commit()
        return redemption

    # -- approve (§16.2 审核通过) ----------------------------------------------------

    async def approve_redemption(
        self,
        db: AsyncSession,
        actor: Actor,
        redemption_id: UUID,
        *,
        audit_context: AuditContext | None = None,
    ) -> RewardRedemption:
        """Consume the freeze into ONE negative REWARD_REDEMPTION entry.

        Releases the reservation (CONSUMED), posts the ledger entry
        (affects_balance=true, affects_ranking=false — spec §17.1:
        spending never ranks) with the source triple over the
        redemption id, flips the status to APPROVED, and leaves the
        stock unit occupied (FULFILLED makes it permanent later). An
        already-APPROVED replay returns the row untouched (no audit
        row — the decision already stands); any other terminal state
        is a typed rejection.
        """
        await self._require_reviewer(db, actor)
        redemption = await self._locked_redemption(db, redemption_id)
        status = RedemptionStatus(redemption.status)
        if status is RedemptionStatus.APPROVED:
            # Idempotent replay: write nothing, still commit to release
            # the row lock (the review-service discipline).
            await db.commit()
            return redemption
        if status not in (RedemptionStatus.REQUESTED, RedemptionStatus.UNDER_REVIEW):
            observed = redemption.status
            await db.rollback()
            raise RedemptionNotReviewableError(redemption_id, observed)
        previous_status = redemption.status

        now = self._clock.now()
        # Lock order: redemption -> wallet -> reservation. The wallet
        # lock keeps the ACTIVE-sum discipline (see request); taking it
        # after the redemption row cannot cycle with request's
        # wallet -> item order (request never locks a redemption row).
        await self._ledger.locked_or_created_wallet(db, redemption.user_id)
        reservation = await self._locked_reservation(db, redemption.id)

        # The flush-only post joins THIS transaction (backend-
        # engineering §5): entry + wallet decrement + status flips are
        # one unit. The UNIQUE source triple is the replay backstop.
        await self._ledger.post_entry(
            db,
            PostLedgerEntry(
                user_id=redemption.user_id,
                ledger_type=LedgerType.REWARD_REDEMPTION,
                amount=-redemption.points,
                source_type=_REDEMPTION_SOURCE,
                source_id=redemption.id,
                affects_balance=True,
                affects_ranking=False,
                operator_id=actor.user_id,
            ),
        )
        reservation.status = ReservationStatus.CONSUMED.value
        reservation.released_at = now
        redemption.status = RedemptionStatus.APPROVED.value
        redemption.decided_at = now
        redemption.decided_by = actor.user_id
        await db.flush()
        await self._audit_decision(
            db,
            actor,
            redemption,
            REDEMPTION_APPROVE,
            previous_status=previous_status,
            audit_context=audit_context,
        )
        await self._record_redemption_decided(db, redemption, approved=True)
        await db.commit()
        return redemption

    # -- audit + notification emitters (G12; MERGE_CARRIES item 2) --------------

    async def _audit_decision(
        self,
        db: AsyncSession,
        actor: Actor,
        redemption: RewardRedemption,
        action: str,
        *,
        previous_status: str,
        audit_context: AuditContext | None = None,
        reason: str | None = None,
        note: str | None = None,
    ) -> None:
        """Append the decision's durable audit row, flush-only inside
        the decision transaction (G12: actor/target/reason/timestamp —
        the timestamp is the database ``created_at``). The context pair
        (whose redemption, which item) rides ``details`` so the audit
        trail answers the first follow-up question without a join; the
        fulfill note rides along when one was given. The §30 snapshot
        pair (0016) carries the status migration — statuses and points
        only, no requester identity fields (G11; the queue's nickname
        stays behind the directory port)."""
        details: dict[str, str] = {
            "user_id": str(redemption.user_id),
            "reward_item_id": str(redemption.reward_item_id),
        }
        if note is not None:
            details["note"] = note
        await self._audit.append(
            db,
            actor=actor,
            action=action,
            target_type=_AUDIT_TARGET_TYPE,
            target_id=str(redemption.id),
            reason=reason,
            before_snapshot={"status": previous_status, "points": redemption.points},
            after_snapshot={"status": redemption.status, "points": redemption.points},
            details=details,
            ip_address=audit_context.ip_address if audit_context else None,
            request_id=audit_context.request_id if audit_context else None,
        )

    # -- notification emitter (MERGE_CARRIES item 2; §25 critical events) --------

    async def _record_redemption_decided(
        self,
        db: AsyncSession,
        redemption: RewardRedemption,
        *,
        approved: bool,
        rejection_reason: str | None = None,
    ) -> None:
        """Record REWARD_REDEMPTION_APPROVED / _REJECTED inside the
        decision transaction (spec §25; the outbox rule).

        Redemption-scoped event keys: each decision lands once per
        redemption by the state machine (the idempotent replays return
        before this), and the port's UNIQUE(event_key, user_id) dedupe
        collapses any racing duplicate. The item NAME (not id) rides
        the payload — it is the frozen template variable.
        """
        if self._notification_recorder is None:
            return
        item_name = await db.scalar(
            select(RewardItem.name).where(RewardItem.id == redemption.reward_item_id)
        )
        assert item_name is not None  # reward_redemptions.reward_item_id FK
        if approved:
            await self._notification_recorder.record_event(
                db,
                event_key=f"redemption:{redemption.id}:approved",
                event_type="REWARD_REDEMPTION_APPROVED",
                user_id=redemption.user_id,
                payload={
                    "item_name": item_name,
                    "points_spent": redemption.points,
                },
            )
        else:
            assert rejection_reason is not None  # the reject gate validated it
            await self._notification_recorder.record_event(
                db,
                event_key=f"redemption:{redemption.id}:rejected",
                event_type="REWARD_REDEMPTION_REJECTED",
                user_id=redemption.user_id,
                payload={
                    "item_name": item_name,
                    "rejection_reason": rejection_reason,
                    "points_refunded": redemption.points,
                },
            )

    # -- reject (§16.2 审核拒绝) ----------------------------------------------------

    async def reject_redemption(
        self,
        db: AsyncSession,
        actor: Actor,
        redemption_id: UUID,
        reason: str,
        *,
        audit_context: AuditContext | None = None,
    ) -> RewardRedemption:
        """Release the points and the stock unit without consuming
        anything: reservation RELEASED, status REJECTED (the derivation
        drops it from occupancy and quota), and deliberately NO ledger
        entry (spec §16.2: 拒绝不产生消费负流水). The reason is
        mandatory, persisted on the row (``rejection_reason``, PR #2
        final review pts-F1), and audited. An already-REJECTED replay
        returns the row (no audit row — the decision already stands).
        """
        reason_text = reason.strip() if isinstance(reason, str) else ""
        if not reason_text:
            # Before any lock: a shape error, not a state conflict.
            raise RedemptionRejectReasonRequiredError(redemption_id)
        await self._require_reviewer(db, actor)
        redemption = await self._locked_redemption(db, redemption_id)
        status = RedemptionStatus(redemption.status)
        if status is RedemptionStatus.REJECTED:
            await db.commit()  # idempotent replay: release the lock
            return redemption
        if status not in (RedemptionStatus.REQUESTED, RedemptionStatus.UNDER_REVIEW):
            observed = redemption.status
            await db.rollback()
            raise RedemptionNotReviewableError(redemption_id, observed)
        previous_status = redemption.status

        now = self._clock.now()
        await self._ledger.locked_or_created_wallet(db, redemption.user_id)
        reservation = await self._locked_reservation(db, redemption.id)
        reservation.status = ReservationStatus.RELEASED.value
        reservation.released_at = now
        redemption.status = RedemptionStatus.REJECTED.value
        redemption.decided_at = now
        redemption.decided_by = actor.user_id
        # pts-F1: the validated reason is PERSISTED on the row (staff
        # surfaces read it back; the student DTO does not carry it) and
        # rides the audit row below.
        redemption.rejection_reason = reason_text
        await db.flush()
        await self._audit_decision(
            db,
            actor,
            redemption,
            REDEMPTION_REJECT,
            previous_status=previous_status,
            audit_context=audit_context,
            reason=reason_text,
        )
        await self._record_redemption_decided(
            db, redemption, approved=False, rejection_reason=reason_text
        )
        await db.commit()
        return redemption

    # -- fulfill (§16.2 发放) ---------------------------------------------------------

    async def fulfill_redemption(
        self,
        db: AsyncSession,
        actor: Actor,
        redemption_id: UUID,
        note: str | None = None,
        *,
        audit_context: AuditContext | None = None,
    ) -> RewardRedemption:
        """Record the physical delivery of an APPROVED redemption
        (spec §16.2: approval and delivery are separate transitions).
        Idempotent: a replay on a FULFILLED row is a no-op that keeps
        the original fulfilled_at/note (no audit row — the decision
        already stands); anything not APPROVED (or already FULFILLED by
        a different path) is a typed rejection. Touches no points —
        fulfillment never re-opens the wallet.
        """
        await self._require_reviewer(db, actor)
        redemption = await self._locked_redemption(db, redemption_id)
        status = RedemptionStatus(redemption.status)
        if status is RedemptionStatus.FULFILLED:
            await db.commit()  # idempotent replay: release the lock
            return redemption
        if status is not RedemptionStatus.APPROVED:
            observed = redemption.status
            await db.rollback()
            raise RedemptionNotFulfillableError(redemption_id, observed)

        note_text = note.strip() if note is not None and note.strip() else None
        previous_status = redemption.status
        redemption.status = RedemptionStatus.FULFILLED.value
        redemption.fulfilled_at = self._clock.now()
        redemption.fulfillment_note = note_text
        await db.flush()
        await self._audit_decision(
            db,
            actor,
            redemption,
            REDEMPTION_FULFILL,
            previous_status=previous_status,
            audit_context=audit_context,
            note=note_text,
        )
        await db.commit()
        return redemption

    # -- reads (plan 05 task 8: the listing surfaces) --------------------------------

    async def list_reward_items(
        self, db: AsyncSession, *, include_disabled: bool = False
    ) -> list[RewardItem]:
        """The redeemable catalogue for the student listing (spec §16):
        enabled items only by default (``include_disabled`` serves the
        future admin catalogue view), stable by name then id so the
        shelf does not reshuffle between requests. Read-only; the
        window verdict is the caller's to compute with ``window_open``
        at its own clock instant."""
        stmt = select(RewardItem)
        if not include_disabled:
            stmt = stmt.where(RewardItem.enabled.is_(True))
        stmt = stmt.order_by(RewardItem.name, RewardItem.id)
        return list((await db.scalars(stmt)).all())

    async def list_my_redemptions(
        self,
        db: AsyncSession,
        *,
        user_id: UUID,
        limit: int,
        offset: int,
    ) -> tuple[list[tuple[RewardRedemption, str]], int]:
        """The caller's own redemption history, newest first, as
        ``(redemption, item_name)`` pairs with offset pagination.

        Caller-scoped by construction: the only filter is the
        authenticated ``user_id`` — another user's redemptions are
        unrepresentable in the query (privacy by construction, spec §40).
        Read-only; no commit."""
        filters = (RewardRedemption.user_id == user_id,)
        total = int(
            await db.scalar(
                select(func.count()).select_from(RewardRedemption).where(*filters)
            )
            or 0
        )
        if total == 0 or offset >= total:
            return [], total
        rows = (
            await db.execute(
                select(RewardRedemption, RewardItem.name)
                .join(RewardItem, RewardRedemption.reward_item_id == RewardItem.id)
                .where(*filters)
                .order_by(
                    RewardRedemption.created_at.desc(), RewardRedemption.id.desc()
                )
                .limit(limit)
                .offset(offset)
            )
        ).all()
        return [(redemption, item_name) for redemption, item_name in rows], total

    async def list_redemptions(
        self,
        db: AsyncSession,
        *,
        statuses: tuple[str, ...] | None = None,
        limit: int,
        offset: int,
    ) -> tuple[list[tuple[RewardRedemption, str]], int]:
        """The staff review queue: ``(redemption, item_name)`` rows,
        OLDEST FIRST (the fair review order), offset-paginated with the
        total.

        ``statuses=None`` (the default) is the PENDING set — REQUESTED
        and UNDER_REVIEW, the decisions that still await a reviewer
        (spec §16.1); an explicit tuple lets the surface find, e.g.,
        APPROVED-but-unfulfilled rows for the fulfillment pass. A
        REJECTED row never appears in the default queue — the flip
        itself released it (spec §16.1)."""
        if statuses is None:
            statuses = (
                RedemptionStatus.REQUESTED.value,
                RedemptionStatus.UNDER_REVIEW.value,
            )
        filters = (RewardRedemption.status.in_(statuses),)
        total = cast(
            "int",
            await db.scalar(
                select(func.count()).select_from(RewardRedemption).where(*filters)
            ),
        )
        rows = (
            await db.execute(
                select(RewardRedemption, RewardItem.name)
                .join(RewardItem, RewardRedemption.reward_item_id == RewardItem.id)
                .where(*filters)
                .order_by(RewardRedemption.created_at, RewardRedemption.id)
                .limit(limit)
                .offset(offset)
            )
        ).all()
        return [(redemption, item_name) for redemption, item_name in rows], total

    # -- shared helpers ----------------------------------------------------------------

    @staticmethod
    async def _require_reviewer(db: AsyncSession, actor: Actor) -> None:
        """The review guard (scoped delegation, Plan 08 T4): ADMIN
        passes globally; a TEACHER passes only with a live REWARD_REVIEW
        grant; everyone else — including a grantless Teacher and any
        Student — is the typed 403. The transport mounts the matching
        ``require_reward_review_actor`` composition (points router);
        this gate is the defense-in-depth twin (the hard-hide
        precedent). The grant read runs on the caller's session so the
        check shares the request's transaction snapshot."""
        if is_admin(actor.role):
            return
        if actor.role is Role.TEACHER and await has_reward_review_grant(
            db, actor.user_id
        ):
            return
        raise RedemptionPermissionDeniedError(actor.user_id, actor.role)

    @staticmethod
    async def _locked_redemption(
        db: AsyncSession, redemption_id: UUID
    ) -> RewardRedemption:
        """The redemption row under FOR UPDATE — the lifecycle
        serializer every decision path enters through."""
        redemption = await db.scalar(
            select(RewardRedemption)
            .where(RewardRedemption.id == redemption_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if redemption is None:
            raise RewardRedemptionNotFoundError(redemption_id)
        return redemption

    @staticmethod
    async def _locked_reservation(
        db: AsyncSession, redemption_id: UUID
    ) -> PointReservation:
        """The redemption's exactly-one reservation row (UNIQUE
        constraint, models.py) under FOR UPDATE, inside the caller's
        redemption-row lock."""
        reservation = await db.scalar(
            select(PointReservation)
            .where(PointReservation.redemption_id == redemption_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if reservation is None:
            # Unreachable while every accepted request writes the pair
            # in one transaction; fail loudly instead of fabricating a
            # freeze (the validation-service unreachable precedent).
            raise RuntimeError(
                f"redemption {redemption_id} has no reservation row; "
                "the request transaction that created it was incomplete"
            )
        return reservation
