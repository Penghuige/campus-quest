"""The demo seed helpers: public innovation content + human-readable
notifications (dev-demo UX sweep).

Drives the seed scripts' reusable functions against the rollback-harness
session and then reads the seeded rows back through the PUBLIC innovation
services — proving the public endpoints really return the demo projects,
achievements, recruitments, and talents, and that ``_notify`` creates the
IN_APP delivery ``InboxService`` requires.
"""

from __future__ import annotations

import importlib.util
from datetime import UTC, datetime
from pathlib import Path
from types import ModuleType

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import FrozenClock
from app.core.security import hash_password
from app.modules.identity.enums import Role, UserStatus
from app.modules.identity.events import Actor
from app.modules.identity.models import User
from app.modules.innovation.public_achievement_service import PublicAchievementService
from app.modules.innovation.public_project_service import PublicProjectService
from app.modules.innovation.public_recruitment_service import PublicRecruitmentService
from app.modules.innovation.public_talent_service import PublicTalentService
from app.modules.innovation.recruitment_schemas import PublicProjectFilters
from app.modules.innovation.talent_schemas import TalentQuery
from app.modules.notifications.enums import DeliveryStatus, NotificationChannel
from app.modules.notifications.inbox_service import InboxService
from app.modules.notifications.models import NotificationDelivery

pytestmark = pytest.mark.integration

_SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
_PASSWORD = "correct-horse-battery"


def _load_script(name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        f"_demo_script_{name}", _SCRIPTS / f"{name}.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


async def _seed_user(
    db: AsyncSession, *, username: str, role: Role, email: str | None = None
) -> User:
    user = User(
        username=username,
        password_hash=hash_password(_PASSWORD),
        nickname=f"演示{username[-2:]}",
        email_normalized=email,
        role=role.value,
        status=UserStatus.ACTIVE.value,
    )
    db.add(user)
    await db.flush()
    return user


async def test_seed_demo_innovation_public_services_return_content(
    db_session: AsyncSession,
) -> None:
    script = _load_script("seed_demo_innovation")
    when = datetime(2031, 3, 1, 8, 0, tzinfo=UTC)
    admin = await _seed_user(
        db_session,
        username="admin@campus.example.edu",
        role=Role.ADMIN,
        email="admin@campus.example.edu",
    )
    assert admin.email_normalized == "admin@campus.example.edu"
    for username in ("20250011", "20250012", "20250013", "20250014", "20250015"):
        await _seed_user(db_session, username=username, role=Role.STUDENT)
    viewer = await db_session.scalar(select(User).where(User.username == "20250015"))
    assert viewer is not None
    actor = Actor(user_id=viewer.id, role=Role.STUDENT)
    clock = FrozenClock(when)

    counts = await script.seed(db_session, now=when)
    assert counts == {
        "projects": 2,
        "achievements": 2,
        "recruitments": 2,
        "talents": 2,
    }
    # A second call is a no-op (deterministic ids / marker check).
    assert await script.seed(db_session, now=when) == {
        "projects": 0,
        "achievements": 0,
        "recruitments": 0,
        "talents": 0,
    }

    achievements = await PublicAchievementService().list_visible(
        db_session, actor=actor, limit=50, offset=0
    )
    assert {item.achievement.title for item in achievements.items} >= {
        "【演示】学习数据分析平台原型",
        "【演示】校园文创主视觉方案",
    }
    recruitment_service = PublicRecruitmentService(clock=clock)
    recruitments = await recruitment_service.list_visible(
        db_session,
        actor=actor,
        filters=PublicProjectFilters(),
        limit=50,
        offset=0,
    )
    assert {item.content.role_name for item in recruitments.items} >= {
        "数据分析伙伴",
        "视觉设计伙伴",
    }
    assert all(item.contact_channels for item in recruitments.items)

    projects = await PublicProjectService(clock=clock).list_visible(
        db_session,
        actor=actor,
        filters=PublicProjectFilters(),
        limit=50,
        offset=0,
    )
    titles = {item.title for item in projects.items}
    assert {"【演示】校园学习数据分析平台", "【演示】校园文创设计协作计划"} <= titles

    talent_service = PublicTalentService(clock=clock, storage=object())  # type: ignore[arg-type]
    talents = await talent_service.list_visible(
        db_session, actor=actor, query=TalentQuery()
    )
    assert {item.name for item in talents.items} >= {"周明轩", "许嘉宁"}
    detail = await talent_service.get_visible(
        db_session, actor=actor, profile_id=talents.items[0].id
    )
    assert detail.content.name in {"周明轩", "许嘉宁"}


async def test_seed_demo_content_notify_creates_in_app_delivery_visible_in_inbox(
    db_session: AsyncSession,
) -> None:
    script = _load_script("seed_demo_content")
    when = datetime(2031, 3, 1, 12, 0, tzinfo=UTC)
    student = await _seed_user(db_session, username="20259999001", role=Role.STUDENT)
    await script._notify(
        db_session,
        student,
        "SUBMISSION_APPROVED",
        "提交已通过审核",
        "「演示任务」的提交已通过审核，60 积分已到账。",
        hours_ago=1,
        read=False,
    )
    await db_session.flush()
    deliveries = list(
        await db_session.scalars(
            select(NotificationDelivery).where(
                NotificationDelivery.user_id == student.id
            )
        )
    )
    assert {d.channel for d in deliveries} == {
        NotificationChannel.IN_APP.value,
        NotificationChannel.SMS.value,
    }
    assert all(d.status == DeliveryStatus.SENT.value for d in deliveries)
    assert all(d.last_error is None for d in deliveries)

    rows, total = await InboxService(clock=FrozenClock(when)).list_inbox(
        db_session, student.id
    )
    assert total == 1
    assert rows[0].title == "提交已通过审核"
    assert "积分已到账" in rows[0].body


def test_deadline_notification_copy_uses_actual_deadline() -> None:
    script = _load_script("seed_demo_content")
    deadline = datetime(2031, 1, 2, 3, 4, tzinfo=UTC)
    title, body = script.deadline_notification_copy(
        "图书馆观察", deadline, "Asia/Shanghai"
    )
    assert title == "任务即将截止"
    assert "图书馆观察" in body
    # 03:04 UTC == 11:04 Asia/Shanghai — the copy names the real instant.
    assert "01月02日 11:04" in body
    assert "DUPLICATE_VALUE" not in body
    assert "PENDING" not in body


def test_demo_staff_accounts_use_realistic_distinct_nicknames() -> None:
    script = _load_script("seed_demo_accounts")
    labels = [label for _, _, label in script.STAFF_ACCOUNTS]
    assert labels == ["教务管理员", "林清老师"]
    assert len(set(labels)) == 2
    # Credentials stay unchanged by the demo-data polish.
    assert script.STUDENT_PASSWORD == "student-demo-2026"
    assert script.STAFF_PASSWORD == "admin-demo-2026"
