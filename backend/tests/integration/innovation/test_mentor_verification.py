"""Real HTTP mentor certification: teacher drafts, ADMIN verdicts, publication."""

import asyncio
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy import delete, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.errors import BusinessError
from app.modules.audit.models import AuditLog
from app.modules.audit.service import AuditLogWriter
from app.modules.identity.dependencies import get_access_token_codec
from app.modules.identity.enums import Role
from app.modules.identity.events import Actor
from app.modules.identity.models import TotpCredential, User, UserSession
from app.modules.identity.session_service import SessionService
from app.modules.innovation.mentor_models import (
    MentorApplication,
    MentorProfile,
    MentorProfileDraft,
)
from app.modules.innovation.mentor_schemas import (
    MentorApplicationSubmit,
    MentorDecision,
    MentorProfileSave,
)
from app.modules.innovation.mentor_verification_service import (
    MentorVerificationService,
)
from app.modules.notifications.enums import NotificationEventType
from app.modules.notifications.models import Notification, NotificationDelivery
from tests.integration.innovation.talent_support import client as client
from tests.integration.innovation.talent_support import clock as clock

pytestmark = pytest.mark.integration
SELF = "/api/v1/ie/me/mentor-profile"
APPLY = "/api/v1/ie/me/mentor-applications"
ADMIN = "/api/v1/admin/ie/mentor-applications"
PUBLIC = "/api/v1/ie/mentors"


def fields(name: str) -> dict[str, object]:
    return {
        "name": name,
        "faculty": "计算机学院",
        "title": "副教授",
        "research_direction": "人工智能与教育技术",
        "introduction": "长期指导学生参与双创项目。",
        "guidance_topics": "智能学习工具、数据分析",
        "mentoring_notes": "每周一次组会，重视过程记录。",
        "achievements": "指导省级大学生创新项目两项。",
        "office_hours": "周三 14:00-16:00",
        "weekly_hours": 4,
        "work_mode": "EITHER",
        "guidance_state": "OPEN_FOR_MENTORING",
        "tags": ["人工智能", "教育技术"],
        "has_public_materials": True,
    }


async def person(db, clock, role=Role.TEACHER, *, totp=False, status="ACTIVE"):
    row = User(
        username=f"mv-{uuid4().hex}",
        password_hash="unused",
        nickname="导师测试",
        role=role.value,
        status=status,
    )
    db.add(row)
    await db.flush()
    if role == Role.ADMIN and totp:
        db.add(
            TotpCredential(
                user_id=row.id, secret_encrypted=b"unused", confirmed_at=clock.now()
            )
        )
        await db.flush()
    _, token = await SessionService(
        clock=clock, access_codec=get_access_token_codec()
    ).issue_session(db, user=row, now=clock.now())
    return row, {"Authorization": f"Bearer {token.access_token}"}


async def saved(client, headers, name: str, *, version: int = 0) -> dict:
    response = await client.put(
        SELF, headers=headers, json={**fields(name), "version": version}
    )
    assert response.status_code == 200, response.text
    return response.json()


async def test_teacher_submits_and_admin_certifies(client, db_session, clock):
    teacher, th = await person(db_session, clock)
    admin, ah = await person(db_session, clock, Role.ADMIN, totp=True)
    name = f"导师{uuid4().hex[:8]}"
    body = fields(name)

    initial = await client.get(SELF, headers=th)
    assert initial.status_code == 200
    assert initial.json() == {
        "profile": None,
        "version": 0,
        "updated_at": None,
        "application": {
            "status": "NOT_APPLIED",
            "application_id": None,
            "version": 0,
            "profile_version": None,
            "requested_at": None,
            "reviewed_at": None,
            "review_comment": None,
        },
    }
    created = await saved(client, th, name)
    assert created["profile"] == body and created["version"] == 1
    applied = await client.post(APPLY, headers=th, json={"profile_version": 1})
    assert applied.status_code == 200 and applied.json()["status"] == "PENDING"
    assert applied.json()["version"] == 1
    assert applied.headers["cache-control"] == "private, no-store"
    assert (
        await client.post(APPLY, headers=th, json={"profile_version": 1})
    ).status_code == 409
    hidden = await client.get(PUBLIC, headers=th, params={"q": name})
    assert hidden.status_code == 200 and hidden.json()["total"] == 0

    queue = await client.get(ADMIN, headers=ah)
    assert queue.status_code == 200 and queue.json()["total"] == 1
    item = queue.json()["items"][0]
    assert item["user_id"] == str(teacher.id)
    assert item["name"] == name and item["version"] == 1
    detail = await client.get(f"{ADMIN}/{teacher.id}", headers=ah)
    assert detail.status_code == 200
    assert detail.json()["profile"] == body
    assert detail.json()["status"] == "PENDING"

    approved = await client.post(
        f"{ADMIN}/{teacher.id}/approve", headers=ah, json={"version": 1}
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "APPROVED" and approved.json()["version"] == 2
    state = (await client.get(SELF, headers=th)).json()
    assert state["application"]["status"] == "APPROVED"
    assert state["profile"]["name"] == name

    visible = await client.get(PUBLIC, headers=th, params={"q": name})
    assert visible.json()["total"] == 1
    public_item = visible.json()["items"][0]
    assert public_item["name"] == name
    for forbidden in ("user_id", "verified_at", "phone", "email"):
        assert forbidden not in public_item
    public_detail = await client.get(f"{PUBLIC}/{public_item['id']}", headers=th)
    assert public_detail.status_code == 200
    assert public_detail.json()["office_hours"] == body["office_hours"]
    assert "phone" not in repr(public_detail.json())

    assert (
        await client.post(APPLY, headers=th, json={"profile_version": 1})
    ).status_code == 409
    assert (
        await client.post(
            f"{ADMIN}/{teacher.id}/approve", headers=ah, json={"version": 1}
        )
    ).status_code == 404

    logs = list(
        await db_session.scalars(
            select(AuditLog).where(
                AuditLog.target_type.in_(["ie_mentor_profile", "ie_mentor_application"])
            )
        )
    )
    assert {log.action for log in logs} >= {
        "IE_MENTOR_PROFILE_SAVE",
        "IE_MENTOR_APPLICATION_SUBMIT",
        "IE_MENTOR_APPLICATION_REVEAL",
        "IE_MENTOR_APPLICATION_APPROVE",
    }
    for log in logs:
        assert not any(
            value in repr((log.details, log.before_snapshot, log.after_snapshot))
            for value in (body["introduction"], body["mentoring_notes"])
        )
    notes = list(
        await db_session.scalars(
            select(Notification).where(
                Notification.user_id == teacher.id,
                Notification.event_type
                == NotificationEventType.IE_MENTOR_APPLICATION_APPROVED.value,
            )
        )
    )
    assert len(notes) == 1 and name in notes[0].body


async def test_rejection_comment_and_resubmission(client, db_session, clock):
    teacher, th = await person(db_session, clock)
    _, ah = await person(db_session, clock, Role.ADMIN, totp=True)
    name = f"导师{uuid4().hex[:8]}"
    await saved(client, th, name)
    assert (
        await client.post(APPLY, headers=th, json={"profile_version": 1})
    ).status_code == 200
    blank = await client.post(
        f"{ADMIN}/{teacher.id}/reject",
        headers=ah,
        json={"version": 1, "comment": "   "},
    )
    assert blank.status_code == 422
    rejected = await client.post(
        f"{ADMIN}/{teacher.id}/reject",
        headers=ah,
        json={"version": 1, "comment": "请补充可指导课题方向"},
    )
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "REJECTED"
    assert rejected.json()["review_comment"] == "请补充可指导课题方向"
    state = (await client.get(SELF, headers=th)).json()
    assert state["application"]["status"] == "REJECTED"
    assert (await client.get(PUBLIC, headers=th, params={"q": name})).json()[
        "total"
    ] == 0
    updated = await saved(client, th, name, version=1)
    assert updated["version"] == 2
    resubmitted = await client.post(APPLY, headers=th, json={"profile_version": 2})
    assert resubmitted.status_code == 200 and resubmitted.json()["status"] == "PENDING"
    assert resubmitted.json()["version"] == 3
    stale = await client.post(
        f"{ADMIN}/{teacher.id}/approve", headers=ah, json={"version": 1}
    )
    assert stale.status_code == 409
    approved = await client.post(
        f"{ADMIN}/{teacher.id}/approve", headers=ah, json={"version": 3}
    )
    assert approved.status_code == 200 and approved.json()["version"] == 4
    assert (await client.get(PUBLIC, headers=th, params={"q": name})).json()[
        "total"
    ] == 1
    notes = list(
        await db_session.scalars(
            select(Notification).where(
                Notification.user_id == teacher.id,
                Notification.event_type
                == NotificationEventType.IE_MENTOR_APPLICATION_REJECTED.value,
            )
        )
    )
    assert len(notes) == 1 and "请补充可指导课题方向" in notes[0].body


async def test_authority_boundaries(client, db_session, clock):
    teacher, th = await person(db_session, clock)
    student, sh = await person(db_session, clock, Role.STUDENT)
    admin, ah = await person(db_session, clock, Role.ADMIN, totp=True)
    _, no_totp = await person(db_session, clock, Role.ADMIN, totp=False)
    assert (await client.get(SELF, headers=th)).status_code == 200
    for headers in (sh, ah):
        assert (await client.get(SELF, headers=headers)).status_code == 403
        assert (
            await client.put(SELF, headers=headers, json={**fields("x"), "version": 0})
        ).status_code == 403
        assert (
            await client.post(APPLY, headers=headers, json={"profile_version": 1})
        ).status_code == 403
    for path in (ADMIN, f"{ADMIN}/{teacher.id}"):
        assert (await client.get(path, headers=th)).status_code == 403
        assert (await client.get(path)).status_code == 401
    # TOTP 2FA is disabled (owner decision 2026-12-18): an ACTIVE Admin
    # without a TOTP credential reaches the review queue; the absent
    # application for this teacher answers not-found, not permission-denied.
    assert (await client.get(ADMIN, headers=no_totp)).status_code == 200
    assert (
        await client.get(f"{ADMIN}/{teacher.id}", headers=no_totp)
    ).status_code == 404
    assert (
        await client.post(
            f"{ADMIN}/{teacher.id}/approve", headers=th, json={"version": 1}
        )
    ).status_code == 403
    assert (
        await client.put(
            SELF,
            headers=th,
            json={**fields("夹带"), "version": 0, "user_id": str(admin.id)},
        )
    ).status_code == 422
    teacher.status = "SUSPENDED"
    await db_session.flush()
    assert (await client.get(SELF, headers=th)).status_code == 403


async def test_profile_versions(client, db_session, clock):
    _, th = await person(db_session, clock)
    name = f"导师{uuid4().hex[:8]}"
    assert (
        await client.put(SELF, headers=th, json={**fields(name), "version": 1})
    ).status_code == 409
    await saved(client, th, name)
    assert (
        await client.put(SELF, headers=th, json={**fields(name), "version": 0})
    ).status_code == 409
    second = await client.put(
        SELF,
        headers=th,
        json={**fields(name), "introduction": "更新后的简介", "version": 1},
    )
    assert second.status_code == 200 and second.json()["version"] == 2
    assert (
        await client.post(APPLY, headers=th, json={"profile_version": 1})
    ).status_code == 409
    assert (
        await client.post(APPLY, headers=th, json={"profile_version": 2})
    ).status_code == 200


def _application(teacher_id, body, **changes):
    base = {
        "user_id": teacher_id,
        "status": "PENDING",
        "version": 1,
        "profile_version": 1,
        **body,
        "requested_at": datetime.now(UTC),
    }
    base.update(changes)
    return MentorApplication(**base)


async def test_database_constraints(db_session, clock):
    teacher, _ = await person(db_session, clock)
    admin, _ = await person(db_session, clock, Role.ADMIN)
    body = fields("约束导师")
    for changes in (
        {"status": "UNKNOWN"},
        {"version": 0},
        {"profile_version": 0},
        {"status": "REJECTED"},
        {"status": "REJECTED", "reviewed_at": clock.now(), "reviewed_by": admin.id},
        {
            "status": "REJECTED",
            "reviewed_at": clock.now(),
            "reviewed_by": teacher.id,
            "review_comment": "不能自审",
        },
    ):
        with pytest.raises(DBAPIError) as refused:
            async with db_session.begin_nested():
                db_session.add(_application(teacher.id, body, **changes))
                await db_session.flush()
        assert refused.value.orig.sqlstate == "23514"

    async with db_session.begin_nested():
        db_session.add(_application(teacher.id, body))
        await db_session.flush()
    with pytest.raises(DBAPIError) as duplicate:
        async with db_session.begin_nested():
            db_session.add(_application(teacher.id, body, version=2))
            await db_session.flush()
    assert duplicate.value.orig.sqlstate == "23505"

    with pytest.raises(DBAPIError) as unverified:
        async with db_session.begin_nested():
            db_session.add(
                MentorProfile(
                    user_id=teacher.id,
                    verified_at=None,
                    **body,
                    is_published=True,
                    created_at=clock.now(),
                    updated_at=clock.now(),
                )
            )
            await db_session.flush()
    assert unverified.value.orig.sqlstate == "23514"


async def test_failed_audit_prevents_every_write(db_session, clock):
    teacher, _ = await person(db_session, clock)
    admin, _ = await person(db_session, clock, Role.ADMIN, totp=True)
    teacher_id, admin_id = teacher.id, admin.id
    actor = Actor(user_id=teacher_id, role=Role.TEACHER)
    admin_actor = Actor(user_id=admin_id, role=Role.ADMIN)
    # Release the fixture savepoint so the deliberate rollbacks below only
    # discard the failed service writes, not the seeded accounts.
    await db_session.commit()

    class FailedAudit(AuditLogWriter):
        async def append(self, *args, **kwargs):
            raise RuntimeError("audit unavailable")

    failing = MentorVerificationService(clock=clock, audit=FailedAudit())
    payload = MentorProfileSave(**fields("审计导师"), version=0)
    with pytest.raises(RuntimeError, match="audit unavailable"):
        await failing.save(db_session, actor=actor, payload=payload)
    await db_session.rollback()
    assert await db_session.get(MentorProfileDraft, teacher_id) is None

    await MentorVerificationService(clock=clock).save(
        db_session, actor=actor, payload=payload
    )
    with pytest.raises(RuntimeError, match="audit unavailable"):
        await failing.submit(
            db_session, actor=actor, payload=MentorApplicationSubmit(profile_version=1)
        )
    await db_session.rollback()
    assert (
        await db_session.scalar(
            select(MentorApplication).where(MentorApplication.user_id == teacher_id)
        )
        is None
    )
    await MentorVerificationService(clock=clock).submit(
        db_session, actor=actor, payload=MentorApplicationSubmit(profile_version=1)
    )
    with pytest.raises(RuntimeError, match="audit unavailable"):
        await failing.approve(
            db_session,
            actor=admin_actor,
            user_id=teacher_id,
            payload=MentorDecision(version=1),
        )
    await db_session.rollback()
    row = await db_session.scalar(
        select(MentorApplication).where(MentorApplication.user_id == teacher_id)
    )
    assert row is not None and row.status == "PENDING" and row.version == 1
    assert (
        await db_session.scalar(
            select(MentorProfile).where(MentorProfile.user_id == teacher_id)
        )
        is None
    )


async def test_concurrent_submissions_leave_one_pending(db_engine, clock):
    sessions = async_sessionmaker(db_engine, expire_on_commit=False)
    ids: list = []
    try:
        async with sessions() as seed:
            teacher, _ = await person(seed, clock)
            ids.append(teacher.id)
            actor = Actor(user_id=teacher.id, role=Role.TEACHER)
            await MentorVerificationService(clock=clock).save(
                seed,
                actor=actor,
                payload=MentorProfileSave(**fields("并发导师"), version=0),
            )
        barrier = asyncio.Barrier(2)
        connections = set()

        async def submit():
            async with sessions() as db:
                connections.add(await db.scalar(text("select pg_backend_pid()")))
                await asyncio.wait_for(barrier.wait(), timeout=10)
                try:
                    result = await MentorVerificationService(clock=clock).submit(
                        db,
                        actor=actor,
                        payload=MentorApplicationSubmit(profile_version=1),
                    )
                    return result.status
                except BusinessError as exc:
                    await db.rollback()
                    return exc.status_code

        results = await asyncio.gather(submit(), submit())
        assert len(connections) == 2
        assert sorted(map(str, results)) == ["409", "PENDING"]
        async with sessions() as reader:
            pending = list(
                await reader.scalars(
                    select(MentorApplication).where(
                        MentorApplication.user_id == teacher.id,
                        MentorApplication.status == "PENDING",
                    )
                )
            )
            assert len(pending) == 1 and pending[0].version == 1
            logs = list(
                await reader.scalars(
                    select(AuditLog).where(
                        AuditLog.action == "IE_MENTOR_APPLICATION_SUBMIT",
                        AuditLog.target_id == str(pending[0].id),
                    )
                )
            )
            assert len(logs) == 1
    finally:
        async with sessions() as cleanup:
            await cleanup.execute(
                delete(NotificationDelivery).where(
                    NotificationDelivery.user_id.in_(ids)
                )
            )
            await cleanup.execute(
                delete(Notification).where(Notification.user_id.in_(ids))
            )
            await cleanup.execute(
                delete(MentorApplication).where(MentorApplication.user_id.in_(ids))
            )
            await cleanup.execute(
                delete(MentorProfileDraft).where(MentorProfileDraft.user_id.in_(ids))
            )
            await cleanup.execute(
                delete(MentorProfile).where(MentorProfile.user_id.in_(ids))
            )
            await cleanup.execute(
                delete(AuditLog).where(AuditLog.actor_user_id.in_(ids))
            )
            await cleanup.execute(
                delete(UserSession).where(UserSession.user_id.in_(ids))
            )
            await cleanup.execute(
                delete(TotpCredential).where(TotpCredential.user_id.in_(ids))
            )
            await cleanup.execute(delete(User).where(User.id.in_(ids)))
            await cleanup.commit()


async def test_public_mentor_directory_filters_and_404(client, db_session, clock):
    teacher, th = await person(db_session, clock)
    _, ah = await person(db_session, clock, Role.ADMIN, totp=True)
    _, sh = await person(db_session, clock, Role.STUDENT)

    name = f"检索导师_{uuid4().hex[:6]}"
    body = fields(name)
    body["faculty"] = "教育信息技术学院"
    body["title"] = "教授"
    body["weekly_hours"] = 8
    body["work_mode"] = "ONLINE"
    body["guidance_state"] = "LIMITED"
    body["tags"] = ["教育技术", "知识图谱"]
    assert (
        await client.put(SELF, headers=th, json={**body, "version": 0})
    ).status_code == 200
    assert (
        await client.post(APPLY, headers=th, json={"profile_version": 1})
    ).status_code == 200
    assert (
        await client.post(
            f"{ADMIN}/{teacher.id}/approve", headers=ah, json={"version": 1}
        )
    ).status_code == 200

    res = await client.get(
        PUBLIC,
        headers=sh,
        params={
            "q": name,
            "faculty": "教育信息技术学院",
            "title": "教授",
            "guidance_state": "LIMITED",
            "work_mode": "ONLINE",
            "min_weekly_hours": 6,
            "tag": "知识图谱",
        },
    )
    assert res.status_code == 200
    assert [item["name"] for item in res.json()["items"]] == [name]

    assert (await client.get(f"{PUBLIC}/{uuid4()}", headers=sh)).status_code == 404


async def test_reapproval_updates_published_projection_and_error_guards(
    client, db_session, clock
):
    teacher, th = await person(db_session, clock)
    other_teacher, _ = await person(db_session, clock)
    suspended_teacher, _ = await person(db_session, clock, status="SUSPENDED")
    student, _ = await person(db_session, clock, Role.STUDENT)
    _, ah = await person(db_session, clock, Role.ADMIN, totp=True)

    # First publication
    first_name = f"初版导师_{uuid4().hex[:6]}"
    assert (
        await client.put(SELF, headers=th, json={**fields(first_name), "version": 0})
    ).status_code == 200
    assert (
        await client.post(APPLY, headers=th, json={"profile_version": 1})
    ).status_code == 200
    assert (
        await client.post(
            f"{ADMIN}/{teacher.id}/approve", headers=ah, json={"version": 1}
        )
    ).status_code == 200

    # No pending application -> reveal/reject 404
    assert (
        await client.get(f"{ADMIN}/{other_teacher.id}", headers=ah)
    ).status_code == 404
    assert (
        await client.post(
            f"{ADMIN}/{teacher.id}/reject",
            headers=ah,
            json={"version": 2, "comment": "无待审"},
        )
    ).status_code == 404
    # Non-teacher / inactive target rejected with 403
    assert (await client.get(f"{ADMIN}/{student.id}", headers=ah)).status_code == 403
    assert (
        await client.get(f"{ADMIN}/{suspended_teacher.id}", headers=ah)
    ).status_code == 403

    # Second revision -> stale reject 409, then approve updates existing ie_mentors row
    updated_name = f"新版导师_{uuid4().hex[:6]}"
    assert (
        await client.put(SELF, headers=th, json={**fields(updated_name), "version": 1})
    ).status_code == 200
    submit_res = await client.post(APPLY, headers=th, json={"profile_version": 2})
    assert submit_res.status_code == 200
    pending_version = submit_res.json()["version"]
    assert (
        await client.post(
            f"{ADMIN}/{teacher.id}/reject",
            headers=ah,
            json={"version": pending_version + 9, "comment": "版本过期"},
        )
    ).status_code == 409
    assert (
        await client.post(
            f"{ADMIN}/{teacher.id}/approve",
            headers=ah,
            json={"version": pending_version},
        )
    ).status_code == 200

    published = await db_session.scalar(
        select(MentorProfile).where(MentorProfile.user_id == teacher.id)
    )
    assert published is not None and published.name == updated_name
