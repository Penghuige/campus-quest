"""Teacher mentor profile drafts and ADMIN-only certification decisions.

The teacher owns exactly one draft (``ie_mentor_profiles``); submitting
freezes an immutable snapshot (``ie_mentor_applications``) and approval
publishes/updates the ``ie_mentors`` projection. Version checks run under
row locks, the partial unique index guarantees one PENDING application per
teacher, and every decision writes audit + an in-app notification in the
same transaction. Public contact data is never stored here.
"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, Select, String, Uuid, column, func, select, table
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import Clock
from app.core.error_codes import ErrorCode
from app.core.errors import BusinessError
from app.modules.audit.context import AuditContext
from app.modules.audit.service import AuditLogWriter
from app.modules.identity.enums import Role, UserStatus
from app.modules.identity.events import Actor
from app.modules.innovation.mentor_models import (
    MentorApplication,
    MentorProfile,
    MentorProfileDraft,
)
from app.modules.innovation.mentor_schemas import (
    MentorApplicationDetail,
    MentorApplicationQueue,
    MentorApplicationQueueItem,
    MentorApplicationState,
    MentorApplicationSubmit,
    MentorDecision,
    MentorFields,
    MentorProfileSave,
    MentorProfileState,
    MentorRejection,
)
from app.modules.notifications.enums import NotificationEventType
from app.modules.notifications.port import NotificationPort

_USERS = table(
    "users", column("id", Uuid), column("role", String), column("status", String)
)
_TOTP = table(
    "totp_credentials",
    column("user_id", Uuid),
    column("confirmed_at", DateTime(timezone=True)),
)

_FIELDS = (
    "name",
    "faculty",
    "title",
    "research_direction",
    "introduction",
    "guidance_topics",
    "mentoring_notes",
    "achievements",
    "office_hours",
    "weekly_hours",
    "work_mode",
    "guidance_state",
    "tags",
    "has_public_materials",
)


def _conflict(message: str) -> BusinessError:
    return BusinessError(ErrorCode.CONFLICT, message, status_code=409)


def _forbidden(message: str) -> BusinessError:
    return BusinessError(ErrorCode.PERMISSION_DENIED, message, status_code=403)


def _not_found(message: str = "导师认定申请不存在") -> BusinessError:
    return BusinessError(ErrorCode.NOT_FOUND, message, status_code=404)


def _fields(row: object) -> dict[str, object]:
    return {name: getattr(row, name) for name in _FIELDS}


def _application_state(row: MentorApplication | None) -> MentorApplicationState:
    if row is None:
        return MentorApplicationState(
            status="NOT_APPLIED",
            application_id=None,
            version=0,
            profile_version=None,
            requested_at=None,
            reviewed_at=None,
            review_comment=None,
        )
    return MentorApplicationState(
        status=row.status,
        application_id=row.id,
        version=row.version,
        profile_version=row.profile_version,
        requested_at=row.requested_at,
        reviewed_at=row.reviewed_at,
        review_comment=row.review_comment,
    )


def _state(
    profile: MentorProfileDraft | None, application: MentorApplication | None
) -> MentorProfileState:
    return MentorProfileState(
        profile=MentorFields(**_fields(profile)) if profile is not None else None,
        version=profile.version if profile is not None else 0,
        updated_at=profile.updated_at if profile is not None else None,
        application=_application_state(application),
    )


def _detail(row: MentorApplication) -> MentorApplicationDetail:
    state = _application_state(row)
    return MentorApplicationDetail(
        **state.model_dump(exclude={"application_id"}),
        user_id=row.user_id,
        application_id=row.id,
        profile=MentorFields(**_fields(row)),
    )


class MentorVerificationService:
    def __init__(
        self,
        *,
        clock: Clock,
        audit: AuditLogWriter | None = None,
        notifications: NotificationPort | None = None,
    ) -> None:
        self._clock = clock
        self._audit = audit if audit is not None else AuditLogWriter()
        self._notifications = (
            notifications
            if notifications is not None
            else NotificationPort(clock=clock)
        )

    async def _require_teacher(
        self, db: AsyncSession, actor: Actor, *, lock: bool = False
    ) -> None:
        statement = select(_USERS.c.role, _USERS.c.status).where(
            _USERS.c.id == actor.user_id
        )
        if lock:
            statement = statement.with_for_update()
        row = (await db.execute(statement)).one_or_none()
        if row is None or row.role != Role.TEACHER:
            raise _forbidden("仅教师账号可维护导师档案")
        if row.status != UserStatus.ACTIVE:
            raise BusinessError(
                ErrorCode.ACCOUNT_NOT_ACTIVE, "账号当前不可用", status_code=403
            )

    async def _admin(
        self, db: AsyncSession, actor: Actor, user_id: UUID | None = None
    ) -> None:
        ids = {actor.user_id} | ({user_id} if user_id is not None else set())
        rows = (
            await db.execute(
                select(_USERS)
                .where(_USERS.c.id.in_(ids))
                .order_by(_USERS.c.id)
                .with_for_update()
            )
        ).all()
        accounts = {row.id: row for row in rows}
        admin = accounts.get(actor.user_id)
        if actor.role != Role.ADMIN or admin is None or admin.role != Role.ADMIN:
            raise _forbidden("仅管理员可处理导师认定申请")
        if admin.status != UserStatus.ACTIVE:
            raise BusinessError(
                ErrorCode.ACCOUNT_NOT_ACTIVE, "账号当前不可用", status_code=403
            )
        confirmed = await db.scalar(
            select(_TOTP.c.confirmed_at)
            .where(_TOTP.c.user_id == actor.user_id)
            .with_for_update()
        )
        if confirmed is None:
            raise BusinessError(
                ErrorCode.TOTP_SETUP_REQUIRED,
                "请先完成管理员双重验证设置",
                status_code=403,
            )
        if user_id is not None:
            target = accounts.get(user_id)
            if target is None:
                raise _not_found()
            if target.role != Role.TEACHER or target.status != UserStatus.ACTIVE:
                raise _forbidden("仅可处理正常教师的导师认定申请")

    async def _latest(
        self, db: AsyncSession, user_id: UUID, *, lock: bool = False
    ) -> MentorApplication | None:
        statement: Select[tuple[MentorApplication]] = (
            select(MentorApplication)
            .where(MentorApplication.user_id == user_id)
            .order_by(
                MentorApplication.requested_at.desc(), MentorApplication.id.desc()
            )
            .limit(1)
            .execution_options(populate_existing=True)
        )
        if lock:
            statement = statement.with_for_update()
        row: MentorApplication | None = await db.scalar(statement)
        return row

    async def read_owned(self, db: AsyncSession, *, actor: Actor) -> MentorProfileState:
        await self._require_teacher(db, actor)
        profile = await db.scalar(
            select(MentorProfileDraft)
            .where(MentorProfileDraft.user_id == actor.user_id)
            .execution_options(populate_existing=True)
        )
        application = await self._latest(db, actor.user_id)
        result = _state(profile, application)
        await db.commit()
        return result

    async def save(
        self,
        db: AsyncSession,
        *,
        actor: Actor,
        payload: MentorProfileSave,
        context: AuditContext | None = None,
    ) -> MentorProfileState:
        await self._require_teacher(db, actor, lock=True)
        profile = await db.scalar(
            select(MentorProfileDraft)
            .where(MentorProfileDraft.user_id == actor.user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if profile is None:
            if payload.version != 0:
                raise _conflict("导师档案尚未创建，请刷新后重新填写")
            profile = MentorProfileDraft(
                user_id=actor.user_id,
                **_fields(payload),
                version=1,
            )
            db.add(profile)
        else:
            if payload.version != profile.version:
                raise _conflict("导师档案已在其他页面更新，请重新读取后再保存")
            for name in _FIELDS:
                setattr(profile, name, getattr(payload, name))
            profile.version += 1
            profile.updated_at = self._clock.now()
        await db.flush()
        await self._audit.append(
            db,
            actor=actor,
            action="IE_MENTOR_PROFILE_SAVE",
            target_type="ie_mentor_profile",
            target_id=str(actor.user_id),
            reason="本人保存导师档案",
            details={"version": profile.version},
            ip_address=context.ip_address if context else None,
            request_id=context.request_id if context else None,
        )
        application = await self._latest(db, actor.user_id)
        result = _state(profile, application)
        await db.commit()
        return result

    async def submit(
        self,
        db: AsyncSession,
        *,
        actor: Actor,
        payload: MentorApplicationSubmit,
        context: AuditContext | None = None,
    ) -> MentorApplicationState:
        await self._require_teacher(db, actor, lock=True)
        profile = await db.scalar(
            select(MentorProfileDraft)
            .where(MentorProfileDraft.user_id == actor.user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if profile is None or profile.version != payload.profile_version:
            raise _conflict("请先保存并读取最新的导师档案，再提交认定申请")
        latest = await self._latest(db, actor.user_id, lock=True)
        if latest is not None and latest.status == "PENDING":
            raise _conflict("已有待审核的导师认定申请，请等待审核结果")
        if (
            latest is not None
            and latest.status == "APPROVED"
            and latest.profile_version == profile.version
        ):
            raise _conflict("导师档案没有新的修改，无需重复提交")
        application = MentorApplication(
            user_id=actor.user_id,
            status="PENDING",
            version=(latest.version if latest is not None else 0) + 1,
            profile_version=profile.version,
            **_fields(profile),
            requested_at=self._clock.now(),
        )
        db.add(application)
        # The profile-row lock serializes concurrent submits; the partial
        # unique index is the database's independent backstop.
        await db.flush()
        await self._audit.append(
            db,
            actor=actor,
            action="IE_MENTOR_APPLICATION_SUBMIT",
            target_type="ie_mentor_application",
            target_id=str(application.id),
            reason="本人提交导师认定申请",
            details={
                "version": application.version,
                "profile_version": application.profile_version,
            },
            ip_address=context.ip_address if context else None,
            request_id=context.request_id if context else None,
        )
        result = _application_state(application)
        await db.commit()
        return result

    async def queue(
        self,
        db: AsyncSession,
        *,
        actor: Actor,
        limit: int,
        offset: int,
        context: AuditContext | None = None,
    ) -> MentorApplicationQueue:
        await self._admin(db, actor)
        eligible = (
            select(MentorApplication)
            .join(_USERS, _USERS.c.id == MentorApplication.user_id)
            .where(
                MentorApplication.status == "PENDING",
                _USERS.c.role == Role.TEACHER,
                _USERS.c.status == UserStatus.ACTIVE,
            )
        )
        total = await db.scalar(select(func.count()).select_from(eligible.subquery()))
        rows = list(
            await db.scalars(
                eligible.order_by(MentorApplication.requested_at, MentorApplication.id)
                .limit(limit)
                .offset(offset)
            )
        )
        result = MentorApplicationQueue(
            items=[
                MentorApplicationQueueItem(
                    user_id=row.user_id,
                    application_id=row.id,
                    name=row.name,
                    faculty=row.faculty,
                    title=row.title,
                    version=row.version,
                    profile_version=row.profile_version,
                    requested_at=row.requested_at,
                )
                for row in rows
            ],
            total=total or 0,
        )
        await self._audit.append(
            db,
            actor=actor,
            action="IE_MENTOR_APPLICATION_QUEUE",
            target_type="ie_mentor_application",
            target_id=str(actor.user_id),
            reason="管理员查看待认定的导师申请目录",
            ip_address=context.ip_address if context else None,
            request_id=context.request_id if context else None,
        )
        await db.commit()
        return result

    async def reveal(
        self,
        db: AsyncSession,
        *,
        actor: Actor,
        user_id: UUID,
        context: AuditContext | None = None,
    ) -> MentorApplicationDetail:
        await self._admin(db, actor, user_id)
        row = await self._latest(db, user_id)
        if row is None:
            raise _not_found()
        result = _detail(row)
        await self._audit.append(
            db,
            actor=actor,
            action="IE_MENTOR_APPLICATION_REVEAL",
            target_type="ie_mentor_application",
            target_id=str(row.id),
            reason="管理员查看导师认定申请快照",
            details={"version": row.version, "profile_version": row.profile_version},
            ip_address=context.ip_address if context else None,
            request_id=context.request_id if context else None,
        )
        await db.commit()
        return result

    async def approve(
        self,
        db: AsyncSession,
        *,
        actor: Actor,
        user_id: UUID,
        payload: MentorDecision,
        context: AuditContext | None = None,
    ) -> MentorApplicationState:
        await self._admin(db, actor, user_id)
        row = await db.scalar(
            select(MentorApplication)
            .where(
                MentorApplication.user_id == user_id,
                MentorApplication.status == "PENDING",
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if row is None:
            raise _not_found()
        if row.version != payload.version:
            raise _conflict("申请状态已改变，请重新查看申请后再决定")
        before = {"status": row.status, "version": row.version}
        now = self._clock.now()
        row.status = "APPROVED"
        row.version += 1
        row.reviewed_at = now
        row.reviewed_by = actor.user_id
        await self._publish(db, row=row, now=now)
        await db.flush()
        await self._audit.append(
            db,
            actor=actor,
            action="IE_MENTOR_APPLICATION_APPROVE",
            target_type="ie_mentor_application",
            target_id=str(row.id),
            reason="管理员通过导师认定",
            details={"profile_version": row.profile_version},
            before_snapshot=before,
            after_snapshot={"status": row.status, "version": row.version},
            ip_address=context.ip_address if context else None,
            request_id=context.request_id if context else None,
        )
        await self._notifications.record_event(
            db,
            event_key=f"ie_mentor_application:{row.id}:approved",
            event_type=NotificationEventType.IE_MENTOR_APPLICATION_APPROVED,
            user_id=row.user_id,
            payload={"mentor_name": row.name},
        )
        result = _application_state(row)
        await db.commit()
        return result

    async def reject(
        self,
        db: AsyncSession,
        *,
        actor: Actor,
        user_id: UUID,
        payload: MentorRejection,
        context: AuditContext | None = None,
    ) -> MentorApplicationState:
        await self._admin(db, actor, user_id)
        row = await db.scalar(
            select(MentorApplication)
            .where(
                MentorApplication.user_id == user_id,
                MentorApplication.status == "PENDING",
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if row is None:
            raise _not_found()
        if row.version != payload.version:
            raise _conflict("申请状态已改变，请重新查看申请后再决定")
        before = {"status": row.status, "version": row.version}
        row.status = "REJECTED"
        row.version += 1
        row.reviewed_at = self._clock.now()
        row.reviewed_by = actor.user_id
        row.review_comment = payload.comment
        await db.flush()
        await self._audit.append(
            db,
            actor=actor,
            action="IE_MENTOR_APPLICATION_REJECT",
            target_type="ie_mentor_application",
            target_id=str(row.id),
            reason="管理员驳回导师认定",
            details={"profile_version": row.profile_version},
            before_snapshot=before,
            after_snapshot={"status": row.status, "version": row.version},
            ip_address=context.ip_address if context else None,
            request_id=context.request_id if context else None,
        )
        await self._notifications.record_event(
            db,
            event_key=f"ie_mentor_application:{row.id}:rejected",
            event_type=NotificationEventType.IE_MENTOR_APPLICATION_REJECTED,
            user_id=row.user_id,
            payload={"mentor_name": row.name, "review_reason": payload.comment},
        )
        result = _application_state(row)
        await db.commit()
        return result

    async def _publish(
        self, db: AsyncSession, *, row: MentorApplication, now: datetime
    ) -> None:
        projection = await db.scalar(
            select(MentorProfile)
            .where(MentorProfile.user_id == row.user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if projection is None:
            projection = MentorProfile(
                user_id=row.user_id,
                **_fields(row),
                is_published=True,
                verified_at=now,
                created_at=now,
                updated_at=now,
            )
            db.add(projection)
            return
        for name in _FIELDS:
            setattr(projection, name, getattr(row, name))
        projection.is_published = True
        projection.verified_at = now
        projection.updated_at = now
