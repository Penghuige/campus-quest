"""Admin catalogue counts: fixed keys, published-only mentors, admin guard."""

from uuid import uuid4

import pytest

from app.modules.identity.models import TotpCredential
from app.modules.innovation.mentor_models import MentorProfile
from tests.integration.innovation.talent_support import account as person
from tests.integration.innovation.talent_support import client as client
from tests.integration.innovation.talent_support import clock as clock

pytestmark = pytest.mark.integration
ADMIN = "/api/v1/admin/ie/overview"


def mentor(name: str, *, published: bool, now):
    return MentorProfile(
        id=uuid4(),
        name=name,
        faculty="统计学院",
        title="讲师",
        research_direction="数据统计",
        introduction="统计概览测试导师",
        guidance_topics="数据分析",
        mentoring_notes="每周答疑",
        achievements="测试成果",
        office_hours="周三下午",
        weekly_hours=4,
        work_mode="ONLINE",
        guidance_state="OPEN_FOR_MENTORING",
        tags=["数据分析"],
        has_public_materials=False,
        is_published=published,
        created_at=now,
        updated_at=now,
    )


async def test_requires_admin(client, db_session, clock):
    _, teacher = await person(db_session, clock, role="TEACHER")
    response = await client.get(ADMIN, headers=teacher)
    assert response.status_code == 403


async def test_counts_published_mentors_only(client, db_session, clock):
    admin_user, admin = await person(db_session, clock, role="ADMIN")
    db_session.add(
        TotpCredential(
            user_id=admin_user.id,
            secret_encrypted=b"unused",
            confirmed_at=clock.now(),
        )
    )
    await db_session.flush()
    before = await client.get(ADMIN, headers=admin)
    assert before.status_code == 200
    assert set(before.json()) == {"projects", "mentors", "talents", "achievements"}
    assert before.headers["cache-control"] == "private, no-store"

    db_session.add(mentor("公开导师", published=True, now=clock.now()))
    db_session.add(mentor("未公开导师", published=False, now=clock.now()))
    await db_session.flush()

    after = (await client.get(ADMIN, headers=admin)).json()
    assert after["mentors"] == before.json()["mentors"] + 1
    assert all(isinstance(after[key], int) for key in after)
