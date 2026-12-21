# backend/app/modules/notifications/inbox_service.py
"""The notification inbox read/mark-read service (spec §25/§28; plan
07 T8) behind the student and admin notification API surfaces.

Three queries, one write — all scoped so the transport layer can never
leak another user's data:

- **Inbox listing** reads ONLY the caller's own `Notification` rows
  (the logical per-user messages, newest first) that are visible as
  in-app messages: either their IN_APP `NotificationDelivery` completed
  a real send (terminal SENT without a "skipped:" marker), OR the
  delivery is a due-now critical-event fan-out (PENDING / RETRYABLE /
  SENDING with `scheduled_at <= now`) that carries no dispatch-time
  suppression path. The second arm removes the up-to-60s beat dependency
  for newly recorded critical notifications (a fresh approval/rejection/
  security/validation message must show immediately after commit, not
  only after the next due-delivery scan): the committed Notification row
  IS the message, and the delivery row still records the worker's
  eventual SENT transition. Deadline reminders and the recruitment
  confirmation nudge are deliberately excluded from the immediate arm —
  they have dispatch-time cancellation/suppression rules (spec §25.2
  "未发送的普通 DDL 提醒必须取消/跳过"; obsolete recruitment cycles), so
  they list only after dispatch resolves them SENT without a skip
  marker. A future-scheduled pending reminder stays invisible before
  its `scheduled_at` (the Notification row commits with the claim
  transaction, but the message only enters the inbox when due and
  dispatched), and a policy skip resolves SENT WITH the marker, so the
  cancelled message never lists. Rows with no IN_APP delivery at all
  (the task's channel set dropped IN_APP, or the account cannot receive)
  are not inbox messages. Provider and delivery state stays invisible
  here by construction — it is operational data, not inbox content; the
  staff failures surface below is its only API projection.
- **Mark-read** is idempotent per message: read state is a property of
  the logical Notification (models.py), so re-marking returns the row
  with its FIRST read_at unchanged rather than bumping the timestamp.
  Ownership is judged under the row lock and answers
  `NotificationNotOwnedError` (PERMISSION_DENIED, the claim-module
  precedent for "the row exists but belongs to another user");
  a missing row answers `NotificationNotFoundError`.
- **Failures listing** is the spec §25.4 "后台可查询失败原因"
  surface (Plan 08 consumes it): FAILED deliveries newest-first with
  `last_error` and `attempts`, staff-guarded at the transport layer.

Transaction ownership (backend-engineering §5): listing methods only
read through the caller's session; `mark_read` commits exactly once,
on the success path, after mutating rows.
"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import Exists, and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import Clock
from app.core.error_codes import ErrorCode
from app.core.errors import BusinessError
from app.modules.notifications.enums import (
    SKIPPED_LAST_ERROR_PREFIX,
    DeliveryStatus,
    NotificationChannel,
    NotificationEventType,
)
from app.modules.notifications.models import Notification, NotificationDelivery
from app.modules.notifications.service import DEADLINE_REMINDER_EVENTS

_NOTIFICATION_NOT_FOUND_MESSAGE = "通知不存在"
_NOTIFICATION_NOT_OWNED_MESSAGE = "不能操作他人的通知"

#: Event types with dispatch-time suppression/cancellation semantics:
#: deadline reminders (spec §25.2 claim-status cancellation) and the
#: recruitment confirmation nudge (obsolete-cycle finalize check). These
#: wait for dispatch to resolve SENT (or SENT-with-skip) before listing.
_DISPATCH_GATED_EVENT_TYPES = frozenset(
    {event.value for event in DEADLINE_REMINDER_EVENTS}
    | {NotificationEventType.IE_RECRUITMENT_CONFIRMATION_DUE.value}
)

_DUE_IN_FLIGHT_STATUSES = (
    DeliveryStatus.PENDING.value,
    DeliveryStatus.RETRYABLE.value,
    DeliveryStatus.SENDING.value,
)


def _in_app_delivery_visible(now: datetime) -> Exists:
    """EXISTS criterion: the notification's IN_APP delivery is visible.

    Two arms (see module docstring):
    1. terminal SENT WITHOUT a policy-skip "skipped:" marker (the
       original §25.2 completed-send gate); or
    2. due-now (``scheduled_at <= now``) PENDING / RETRYABLE / SENDING on
       a critical-event type with no dispatch-time cancellation path —
       the immediate-visibility arm that removes the 60s beat delay for
       freshly recorded critical notifications.

    Future-scheduled reminders, dispatch-gated event types before their
    SENT resolution, SENT-by-skip rows, and rows with no IN_APP delivery
    all fail it. Correlated against `Notification.id`, so it drops into
    both the page query and the count; the delivery-side
    `ix_notification_deliveries_notification_id` index carries the probe.
    """

    skip_marker = f"{SKIPPED_LAST_ERROR_PREFIX}%"
    completed = and_(
        NotificationDelivery.status == DeliveryStatus.SENT.value,
        or_(
            NotificationDelivery.last_error.is_(None),
            ~NotificationDelivery.last_error.like(skip_marker),
        ),
    )
    due_critical = and_(
        NotificationDelivery.status.in_(_DUE_IN_FLIGHT_STATUSES),
        NotificationDelivery.scheduled_at <= now,
        ~Notification.event_type.in_(_DISPATCH_GATED_EVENT_TYPES),
    )
    return (
        select(NotificationDelivery.id)
        .where(
            NotificationDelivery.notification_id == Notification.id,
            NotificationDelivery.channel == NotificationChannel.IN_APP.value,
            or_(completed, due_critical),
        )
        .exists()
    )


class NotificationNotFoundError(BusinessError):
    """No Notification row for the id (the §29 404 shape)."""

    def __init__(self, notification_id: UUID) -> None:
        super().__init__(
            ErrorCode.NOT_FOUND,
            _NOTIFICATION_NOT_FOUND_MESSAGE,
            status_code=404,
            details={"notification_id": str(notification_id)},
        )


class NotificationNotOwnedError(BusinessError):
    """The notification exists but belongs to another user (the
    claim-module ClaimNotOwnedError precedent: PERMISSION_DENIED 403)."""

    def __init__(self, notification_id: UUID, user_id: UUID) -> None:
        super().__init__(
            ErrorCode.PERMISSION_DENIED,
            _NOTIFICATION_NOT_OWNED_MESSAGE,
            status_code=403,
            details={
                "notification_id": str(notification_id),
                "user_id": str(user_id),
            },
        )


class InboxService:
    """Own-scoped inbox queries and the idempotent mark-read write."""

    def __init__(self, *, clock: Clock) -> None:
        # `clock` stamps read_at: one business-time source per request,
        # shared with the composition root that built this service.
        self._clock = clock

    async def list_inbox(
        self,
        db: AsyncSession,
        user_id: UUID,
        *,
        unread_only: bool = False,
        limit: int = 20,
        offset: int = 0,
    ) -> tuple[list[Notification], int]:
        """The user's own delivered notifications, newest first, plus
        the total matching the filter (the page metadata).

        Only rows whose IN_APP delivery completed a real send — or a
        due-now critical-event delivery awaiting dispatch
        (`_in_app_delivery_visible`, the §25.2 timing/cancellation gate
        plus the immediate critical-event arm) — list; the same predicate
        bounds `total` and the `unread_only` variant, so counts and pages
        can never disagree about what an inbox message is.
        """

        conditions = [
            Notification.user_id == user_id,
            _in_app_delivery_visible(self._clock.now()),
        ]
        if unread_only:
            conditions.append(Notification.read_at.is_(None))
        rows = (
            await db.scalars(
                select(Notification)
                .where(*conditions)
                .order_by(Notification.created_at.desc(), Notification.id.desc())
                .offset(offset)
                .limit(limit)
            )
        ).all()
        total = (
            await db.scalar(
                select(func.count()).select_from(Notification).where(*conditions)
            )
            or 0
        )
        return list(rows), int(total)

    async def mark_read(
        self, db: AsyncSession, notification_id: UUID, user_id: UUID
    ) -> Notification:
        """Mark the caller's own notification read, idempotently.

        The row is locked for the ownership check + write so two
        concurrent marks cannot interleave; an already-read row returns
        unchanged (first read_at wins). Commits exactly once, only when
        a write happened.
        """

        notification = (
            await db.scalars(
                select(Notification)
                .where(Notification.id == notification_id)
                .with_for_update()
            )
        ).one_or_none()
        if notification is None:
            raise NotificationNotFoundError(notification_id)
        if notification.user_id != user_id:
            raise NotificationNotOwnedError(notification_id, user_id)
        if notification.read_at is None:
            notification.read_at = self._clock.now()
            await db.commit()
        return notification

    async def list_failures(
        self, db: AsyncSession, *, limit: int = 20, offset: int = 0
    ) -> tuple[list[NotificationDelivery], int]:
        """FAILED deliveries, most recently updated first, with the
        total (the spec §25.4 staff failure query Plan 08 builds on).

        Ordering by `updated_at` DESC puts the freshest failure at the
        top of page one; `last_error` carries the taxonomy token the
        delivery service records ("permanent:..." / "temporary:..." /
        "unknown_outcome:...").
        """

        condition = NotificationDelivery.status == DeliveryStatus.FAILED.value
        rows = (
            await db.scalars(
                select(NotificationDelivery)
                .where(condition)
                .order_by(
                    NotificationDelivery.updated_at.desc(),
                    NotificationDelivery.id.desc(),
                )
                .offset(offset)
                .limit(limit)
            )
        ).all()
        total = (
            await db.scalar(
                select(func.count()).select_from(NotificationDelivery).where(condition)
            )
            or 0
        )
        return list(rows), int(total)
