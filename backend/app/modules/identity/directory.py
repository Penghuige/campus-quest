# backend/app/modules/identity/directory.py
"""Cross-module identity read and lock-order port (docs/architecture/interfaces.md).

Non-identity modules read account facts and acquire user row locks through
this port rather than importing ``identity.models.User`` directly:
- ``UserDirectory`` / ``UserSummary``: role/status lookups without contact PII.
- ``NotificationRecipient`` / ``get_notification_recipient``: minimal contact
  and status projection for notification routing.
- ``lock_user_for_update``: write-free row lock for callers following the
  global ``user -> claim`` lock order.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol, runtime_checkable
from uuid import UUID

from sqlalchemy import String, Uuid, column, or_, select, table
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.enums import Role, UserStatus
from app.modules.identity.models import User
from app.modules.identity.repository import UserRepository

__all__ = [
    "DisplayHonorTitleResolver",
    "DisplayProfile",
    "NotificationRecipient",
    "NotificationRecipientSnapshot",
    "SqlAlchemyUserDirectory",
    "TeacherCandidate",
    "UserDirectory",
    "UserSummary",
    "get_notification_recipient",
    "lock_user_for_update",
    "resolve_display_honor_title",
]

# Lock/verify seam for the rankings-owned honors table (see module
# docstring): a typed Core-level light table, NOT the rankings ORM
# model — the Python-level dependency direction of interfaces.md stays
# identity <- rankings, and only the two columns the display read needs
# ride the join.
_HONORS_TITLE = table(
    "honors",
    column("id", Uuid),
    column("name", String),
)

# The display-honor pointer's seam over users: a Core light table on
# purpose — the pointer is WRITTEN cross-module by rankings' own Core
# UPDATE (honor_service.set_display_honor over ITS light table), which
# the identity map would otherwise mask until expiry, so the read must
# not go through the identity-mapped ORM row.
_USERS_POINTER = table(
    "users",
    column("id", Uuid),
    column("display_honor_id", Uuid),
)


@dataclass(frozen=True, slots=True)
class UserSummary:
    """The frozen cross-module view of one account (no contact fields)."""

    user_id: UUID
    username: str
    role: Role
    status: UserStatus


@dataclass(frozen=True, slots=True)
class TeacherCandidate:
    """Minimal directory entry for the collaborator picker: id plus the
    display fields a teacher/admin can safely see (no contact PII)."""

    user_id: UUID
    username: str
    nickname: str


@runtime_checkable
class NotificationRecipient(Protocol):
    """Read-only account contact/status shape required by notification routing."""

    @property
    def id(self) -> UUID: ...

    @property
    def status(self) -> str: ...

    @property
    def phone_e164(self) -> str | None: ...

    @property
    def email_normalized(self) -> str | None: ...

    @property
    def email_verified_at(self) -> datetime | None: ...


@dataclass(frozen=True, slots=True)
class NotificationRecipientSnapshot:
    """Frozen identity-owned projection for notification delivery."""

    id: UUID
    status: str
    phone_e164: str | None
    email_normalized: str | None
    email_verified_at: datetime | None


async def get_notification_recipient(
    session: AsyncSession, user_id: UUID
) -> NotificationRecipientSnapshot | None:
    """Read notification routing/contact fields without exposing the User ORM."""
    row = (
        await session.execute(
            select(
                User.id,
                User.status,
                User.phone_e164,
                User.email_normalized,
                User.email_verified_at,
            ).where(User.id == user_id)
        )
    ).one_or_none()
    if row is None:
        return None
    return NotificationRecipientSnapshot(
        id=row.id,
        status=row.status,
        phone_e164=row.phone_e164,
        email_normalized=row.email_normalized,
        email_verified_at=row.email_verified_at,
    )


@dataclass(frozen=True, slots=True)
class DisplayProfile:
    """The ranking-safe display facts of one account (spec §17/§40).

    Exactly nickname plus the optional display-honor title: no username
    (student number), no ids, no contact fields. The title is the ONE
    honor the user chose to display (``users.display_honor_id``; the
    Plan 05 Task 7 honors module owns the choice) and stays ``None``
    while unset.
    """

    nickname: str
    display_honor_title: str | None = None


@runtime_checkable
class UserDirectory(Protocol):
    """Read-only identity lookups for non-identity modules."""

    async def find_by_username(
        self, session: AsyncSession, username: str
    ) -> UserSummary | None: ...

    async def find_by_email(
        self, session: AsyncSession, email: str
    ) -> UserSummary | None: ...

    async def get_role(self, session: AsyncSession, user_id: UUID) -> Role | None: ...

    async def get_display_profile(
        self, session: AsyncSession, user_id: UUID
    ) -> DisplayProfile | None: ...

    async def search_active_teachers(
        self, session: AsyncSession, *, query: str, limit: int
    ) -> list[TeacherCandidate]: ...


def _summary(user: User) -> UserSummary:
    return UserSummary(
        user_id=user.id,
        username=user.username,
        role=Role(user.role),
        status=UserStatus(user.status),
    )


async def lock_user_for_update(session: AsyncSession, user_id: UUID) -> None:
    """Lock an account in the caller's transaction without exposing its ORM row.

    This is only the cross-module lock-order primitive: it deliberately does
    not reject missing or inactive accounts. Each use case retains its own
    eligibility policy after the lock has been acquired.
    """
    await session.execute(select(User.id).where(User.id == user_id).with_for_update())


# The injectable display-honor title read: (session, user_id) -> the
# chosen honor's name, or None while unset. Unit tests fake it; the
# production default below joins the light tables.
DisplayHonorTitleResolver = Callable[[AsyncSession, UUID], Awaitable[str | None]]


async def resolve_display_honor_title(
    session: AsyncSession, user_id: UUID
) -> str | None:
    """The user's CHOSEN display honor's name, in ONE fresh Core SELECT.

    ``users.display_honor_id`` JOIN ``honors.name`` over the two light
    tables: fresh on purpose, because the pointer is written by
    rankings' cross-module Core UPDATE, which an identity-mapped ORM
    read would mask until expiry. ``None`` while unset (or pointing at
    a row the join cannot find).
    """
    stmt = (
        select(_HONORS_TITLE.c.name)
        .select_from(
            _USERS_POINTER.join(
                _HONORS_TITLE,
                _USERS_POINTER.c.display_honor_id == _HONORS_TITLE.c.id,
            )
        )
        .where(_USERS_POINTER.c.id == user_id)
    )
    return await session.scalar(stmt)


class SqlAlchemyUserDirectory:
    """The identity module's concrete ``UserDirectory`` implementation.

    Constructor-injected repository and display-honor title resolver
    (both default to the real ones) so unit tests substitute stubs;
    production wiring needs no arguments.
    """

    def __init__(
        self,
        users: UserRepository | None = None,
        honor_title_resolver: DisplayHonorTitleResolver | None = None,
    ) -> None:
        self._users: UserRepository = users if users is not None else UserRepository()
        self._honor_title: DisplayHonorTitleResolver = (
            honor_title_resolver
            if honor_title_resolver is not None
            else resolve_display_honor_title
        )

    async def find_by_username(
        self, session: AsyncSession, username: str
    ) -> UserSummary | None:
        """The account holding exactly ``username`` (spec §5.2 match)."""
        user = await self._users.find_by_username(session, username)
        return None if user is None else _summary(user)

    async def find_by_email(
        self, session: AsyncSession, email: str
    ) -> UserSummary | None:
        """The account holding ``email`` (normalized here, spec §5.5)."""
        user = await self._users.find_by_email_normalized(
            session, email.strip().lower()
        )
        return None if user is None else _summary(user)

    async def get_role(self, session: AsyncSession, user_id: UUID) -> Role | None:
        """The account's role, or ``None`` when the id is unknown."""
        user = await self._users.find_by_id(session, user_id)
        return None if user is None else Role(user.role)

    async def get_display_profile(
        self, session: AsyncSession, user_id: UUID
    ) -> DisplayProfile | None:
        """The account's ranking display facts (spec §17: nickname + honor).

        Nickname and user existence delegate to the repository
        (``find_by_id``); the honor title — the user's CHOSEN display
        honor (``users.display_honor_id``, migration 0008), not "any
        honor they own" — comes from the injected resolver, whose
        production default is a fresh Core SELECT over the honors light
        table (see ``resolve_display_honor_title`` for why fresh).
        """
        user = await self._users.find_by_id(session, user_id)
        if user is None:
            return None
        title = await self._honor_title(session, user_id)
        return DisplayProfile(nickname=user.nickname, display_honor_title=title)

    async def search_active_teachers(
        self, session: AsyncSession, *, query: str, limit: int
    ) -> list[TeacherCandidate]:
        """Bounded search over ACTIVE TEACHER accounts by username,
        nickname, or (search-only) email; returns id/nickname/username.

        ``limit`` is clamped to 1..20 so a caller cannot ask for the
        whole staff directory; ``%``/``_``/``\\`` in the query are
        escaped so they match literally.
        """
        if limit < 1:
            return []
        bounded = min(limit, 20)
        statement = select(User.id, User.username, User.nickname).where(
            User.role == Role.TEACHER.value,
            User.status == UserStatus.ACTIVE.value,
        )
        term = query.strip() if isinstance(query, str) else ""
        if term:
            escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            pattern = f"%{escaped}%"
            statement = statement.where(
                or_(
                    User.username.ilike(pattern, escape="\\"),
                    User.nickname.ilike(pattern, escape="\\"),
                    User.email_normalized.ilike(pattern, escape="\\"),
                )
            )
        statement = statement.order_by(User.username, User.id).limit(bounded)
        rows = (await session.execute(statement)).all()
        return [
            TeacherCandidate(
                user_id=row.id, username=row.username, nickname=row.nickname
            )
            for row in rows
        ]
