"""Seed credible innovation-board demo content into the dev database.

Usage (from backend/, dev-stack env exported — same shape as
seed_demo_accounts.py):
  uv run python scripts/seed_demo_innovation.py

Builds on the demo ACCOUNTS (``seed_demo_accounts.py``) and seeds a small
set of PUBLISHED innovation content that the public endpoints return:

- 2 projects (with owner profile + APPROVED owner qualification),
- 2 approved achievements (immutable revision + review case + workflow),
- 2 open recruitments (revision + authorized contact channel), and
- 2 visible talent profiles (with seeded skill tags).

The rows mirror the exact persistence shapes the innovation services
write (snapshots, fingerprints, revision numbers, contact-free public
content). Idempotent: the deterministic demo ids make a second run a
no-op (the whole seed commits in one transaction, so it is all-or-nothing).
Existing mentor demo content is seeded separately by
``seed_demo_mentors.py``.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import NAMESPACE_URL, UUID, uuid5

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.modules.identity.models import User
from app.modules.innovation.models import (
    AchievementDraft,
    OwnerProfile,
    OwnerQualification,
    ProjectDraft,
)
from app.modules.innovation.recruitment_models import (
    RecruitmentContactAuthorization,
    RecruitmentDraft,
    RecruitmentRevision,
)
from app.modules.innovation.review_models import (
    AchievementReviewCase,
    AchievementRevision,
    AchievementWorkflow,
)
from app.modules.innovation.talent_models import (
    TalentProfile,
    TalentRevision,
    TalentTag,
)

MARKER = "【演示】"
_DEMO_NAMESPACE = "campusquest-demo-innovation"


def _id(name: str) -> UUID:
    return uuid5(NAMESPACE_URL, f"{_DEMO_NAMESPACE}:{name}")


def _fingerprint(payload: object) -> str:
    return hashlib.sha256(
        json.dumps(
            payload, sort_keys=True, ensure_ascii=False, separators=(",", ":")
        ).encode("utf-8")
    ).hexdigest()


async def _get_student(session: AsyncSession, username: str) -> User:
    user = await session.scalar(select(User).where(User.username == username))
    if user is None:
        raise SystemExit(
            f"missing demo account {username} — run seed_demo_accounts.py first"
        )
    return user


async def _ensure_owner(
    session: AsyncSession,
    *,
    user: User,
    admin: User,
    name: str,
    major: str,
    grade: str,
    now: datetime,
) -> OwnerProfile:
    profile = await session.get(OwnerProfile, user.id)
    if profile is None:
        profile = OwnerProfile(
            user_id=user.id,
            name=name,
            student_no=user.username,
            major=major,
            grade=grade,
            version=1,
            created_at=now,
            updated_at=now,
        )
        session.add(profile)
        await session.flush()
    qualification = await session.get(OwnerQualification, user.id)
    if qualification is None:
        session.add(
            OwnerQualification(
                user_id=user.id,
                status="APPROVED",
                version=1,
                profile_version=profile.version,
                name=profile.name,
                student_no=profile.student_no,
                major=profile.major,
                grade=profile.grade,
                requested_at=now,
                approved_at=now,
                approved_by=admin.id,
            )
        )
        await session.flush()
    return profile


async def _ensure_tags(session: AsyncSession) -> list[TalentTag]:
    seeds = (
        ("skill-tag:data", "数据分析", 0),
        ("skill-tag:research", "用户研究", 1),
        ("skill-tag:frontend", "前端开发", 2),
    )
    tags: list[TalentTag] = []
    for key, name, position in seeds:
        tag = await session.scalar(select(TalentTag).where(TalentTag.name == name))
        if tag is None:
            tag = TalentTag(id=_id(key), name=name, enabled=True, position=position)
            session.add(tag)
        tags.append(tag)
    await session.flush()
    return tags


async def _seed_project(
    session: AsyncSession,
    *,
    key: str,
    owner: User,
    title: str,
    summary: str,
    direction: str,
    stage: str,
    team_status: str,
    now: datetime,
) -> ProjectDraft:
    project_id = _id(f"project:{key}")
    payload = {
        "title": title,
        "summary": summary,
        "direction": direction,
        "stage": stage,
        "team_status": team_status,
    }
    project = ProjectDraft(
        id=project_id,
        owner_user_id=owner.id,
        creation_request_id=_id(f"project-request:{key}"),
        creation_payload_fingerprint=_fingerprint(payload),
        title=title,
        summary=summary,
        direction=direction,
        stage=stage,
        team_status=team_status,
        version=1,
        created_at=now,
        updated_at=now,
    )
    session.add(project)
    await session.flush()
    return project


async def _seed_achievement(
    session: AsyncSession,
    *,
    key: str,
    project: ProjectDraft,
    profile: OwnerProfile,
    title: str,
    description: str,
    work_url: str,
    award_text: str,
    now: datetime,
) -> AchievementDraft:
    achievement_id = _id(f"achievement:{key}")
    project_content = {
        "title": project.title,
        "summary": project.summary,
        "direction": project.direction,
        "stage": project.stage,
        "team_status": project.team_status,
    }
    achievement_content = {
        "title": title,
        "description": description,
        "work_url": work_url,
        "award_text": award_text,
    }
    owner_profile = {
        "name": profile.name,
        "student_no": profile.student_no,
        "major": profile.major,
        "grade": profile.grade,
    }
    achievement = AchievementDraft(
        id=achievement_id,
        project_id=project.id,
        creation_request_id=_id(f"achievement-request:{key}"),
        creation_payload_fingerprint=_fingerprint(achievement_content),
        title=title,
        description=description,
        work_url=work_url,
        award_text=award_text,
        version=1,
        created_at=now,
        updated_at=now,
    )
    session.add(achievement)
    await session.flush()
    revision = AchievementRevision(
        id=_id(f"achievement-revision:{key}"),
        achievement_id=achievement.id,
        number=1,
        creation_request_id=_id(f"achievement-revision-request:{key}"),
        creation_payload_fingerprint=_fingerprint(
            {"operation": "SUBMIT", "achievement_content": achievement_content}
        ),
        operation="SUBMIT",
        project_version=1,
        achievement_version=1,
        project_content=project_content,
        achievement_content=achievement_content,
        owner_profile=owner_profile,
        created_at=now,
    )
    session.add(revision)
    await session.flush()
    session.add(
        AchievementReviewCase(
            id=_id(f"achievement-case:{key}"),
            achievement_id=achievement.id,
            revision_id=revision.id,
            status="APPROVED",
            version=2,
            submitted_at=now,
            decided_at=now,
            decision_request_id=_id(f"achievement-decision:{key}"),
            decision_payload_fingerprint=_fingerprint(
                {"decision": "APPROVED", "achievement_id": str(achievement.id)}
            ),
        )
    )
    session.add(
        AchievementWorkflow(
            achievement_id=achievement.id,
            first_review_state="APPROVED",
            moderation_state="NORMAL",
            version=2,
            public_revision_id=revision.id,
            first_approved_at=now,
            latest_update_at=now,
        )
    )
    await session.flush()
    return achievement


async def _seed_recruitment(
    session: AsyncSession,
    *,
    key: str,
    project: ProjectDraft,
    fields: dict[str, object],
    deadline_at: datetime,
    now: datetime,
) -> RecruitmentDraft:
    payload = dict(fields)
    payload["deadline_at"] = deadline_at.isoformat()
    recruitment_id = _id(f"recruitment:{key}")
    draft = RecruitmentDraft(
        id=recruitment_id,
        project_id=project.id,
        creation_request_id=_id(f"recruitment-request:{key}"),
        creation_fingerprint=_fingerprint(payload),
        fields=payload,
        version=1,
        status="DRAFT",
        moderation_state="NORMAL",
        created_at=now,
        updated_at=now,
    )
    session.add(draft)
    await session.flush()
    content = dict(payload)
    contacts = content.pop("contacts")
    assert isinstance(contacts, list)
    revision = RecruitmentRevision(
        id=_id(f"recruitment-revision:{key}"),
        recruitment_id=draft.id,
        number=1,
        content=content,
        created_at=now,
    )
    session.add(revision)
    await session.flush()
    for contact in contacts:
        assert isinstance(contact, dict)
        session.add(
            RecruitmentContactAuthorization(
                id=_id(f"recruitment-contact:{key}:{contact['channel']}"),
                recruitment_id=draft.id,
                revision_id=revision.id,
                channel=contact["channel"],
                value=contact["value"],
                authorized_at=now,
            )
        )
    draft.public_revision_id = revision.id
    draft.cycle_id = _id(f"recruitment-cycle:{key}")
    draft.status = "OPEN"
    draft.deadline_at = deadline_at
    draft.last_confirmed_at = None
    draft.next_remind_at = None
    await session.flush()
    return draft


async def _seed_talent(
    session: AsyncSession,
    *,
    key: str,
    owner: User,
    tags: list[TalentTag],
    fields: dict[str, object],
    contacts: list[dict[str, str]],
    now: datetime,
) -> TalentProfile:
    profile_id = _id(f"talent:{key}")
    tag_ids = [str(tag.id) for tag in tags]
    fields_payload = dict(fields)
    fields_payload["tag_ids"] = tag_ids
    fields_payload["file_ids"] = []
    fields_payload["contacts"] = contacts
    content = {key: value for key, value in fields.items() if key != "contacts"}
    content["tag_ids"] = tag_ids
    content["file_ids"] = []
    content["tags"] = [{"id": str(tag.id), "name": tag.name} for tag in tags]

    profile = TalentProfile(
        id=profile_id,
        owner_user_id=owner.id,
        fields=fields_payload,
        version=1,
        public_version=0,
        visibility="HIDDEN",
        moderation_state="NORMAL",
        created_at=now,
        updated_at=now,
    )
    session.add(profile)
    await session.flush()
    revision = TalentRevision(
        id=_id(f"talent-revision:{key}"),
        profile_id=profile.id,
        number=1,
        content=content,
        contacts=contacts,
        created_at=now,
    )
    session.add(revision)
    await session.flush()
    profile.public_version = 1
    profile.visibility = "VISIBLE"
    profile.public_revision_id = revision.id
    profile.public_updated_at = now
    await session.flush()
    return profile


async def seed(session: AsyncSession, *, now: datetime | None = None) -> dict[str, int]:
    """Write the innovation demo set through ``session`` (flush only —
    the caller commits). Returns counts of newly created rows."""
    when = now if now is not None else datetime.now(UTC).replace(microsecond=0)
    existing = await session.scalar(
        select(ProjectDraft.id).where(
            ProjectDraft.id == _id("project:learning-analytics")
        )
    )
    if existing is not None:
        return {"projects": 0, "achievements": 0, "recruitments": 0, "talents": 0}

    admin = await session.scalar(
        select(User).where(User.email_normalized == "admin@campus.example.edu")
    )
    if admin is None:
        raise SystemExit("missing admin demo account — run seed_demo_accounts.py first")
    student_a = await _get_student(session, "20250011")
    student_b = await _get_student(session, "20250012")
    student_c = await _get_student(session, "20250013")
    student_d = await _get_student(session, "20250014")

    profile_a = await _ensure_owner(
        session,
        user=student_a,
        admin=admin,
        name="陈思远",
        major="教育技术学",
        grade="2024级",
        now=when,
    )
    profile_b = await _ensure_owner(
        session,
        user=student_b,
        admin=admin,
        name="林晓彤",
        major="视觉传达设计",
        grade="2023级",
        now=when,
    )

    tags = await _ensure_tags(session)

    project_a = await _seed_project(
        session,
        key="learning-analytics",
        owner=student_a,
        title=f"{MARKER}校园学习数据分析平台",
        summary="基于课程学习行为数据，帮助同学复盘学习节奏与效率。",
        direction="教育科技",
        stage="原型开发",
        team_status="核心成员 2 人，欢迎数据分析与设计同学加入",
        now=when,
    )
    project_b = await _seed_project(
        session,
        key="campus-visual",
        owner=student_b,
        title=f"{MARKER}校园文创设计协作计划",
        summary="聚合校园文化元素，产出可落地的文创周边与活动视觉方案。",
        direction="文化创意",
        stage="方案征集",
        team_status="已有设计 1 人，招募策划与运营伙伴",
        now=when,
    )

    await _seed_achievement(
        session,
        key="learning-dashboard",
        project=project_a,
        profile=profile_a,
        title=f"{MARKER}学习数据分析平台原型",
        description="完成课程学习行为数据看板原型，支持周学习时长与任务完成率可视化。",
        work_url="https://example.edu/demo/learning-dashboard",
        award_text="校级创新创业训练计划立项",
        now=when,
    )
    await _seed_achievement(
        session,
        key="campus-visual-key",
        project=project_b,
        profile=profile_b,
        title=f"{MARKER}校园文创主视觉方案",
        description="完成一套融合校训与校园地标的文创主视觉方案，并用于迎新活动。",
        work_url="https://example.edu/demo/campus-visual",
        award_text="院级文创设计征集优秀方案",
        now=when,
    )

    base_recruitment = {
        "project_title": "",
        "direction": "教育科技",
        "stage": "原型开发",
        "introduction": "项目已产出学习数据看板原型，希望找到愿意一起打磨产品的伙伴。",
        "idea_stage": False,
        "goal": "完成一轮真实用户试用并整理改进清单。",
        "initial_plan": "先做 5 位同学的可用性访谈，再迭代一次仪表盘。",
        "role_name": "数据分析伙伴",
        "headcount": 2,
        "duties": "清洗课程行为数据，搭建周报指标与可视化图表。",
        "requirements": "熟悉 Python 或表格分析，每周能投入 4 小时以上。",
        "time_commitment": "每周约 4-6 小时",
        "beginner_friendly": True,
        "deadline_at": None,
        "contacts": [{"channel": "WECHAT", "value": "campus_demo_01"}],
    }
    await _seed_recruitment(
        session,
        key="learning-analytics-role",
        project=project_a,
        fields=base_recruitment | {"project_title": project_a.title},
        deadline_at=when + timedelta(days=30),
        now=when,
    )
    visual_recruitment = {
        "project_title": project_b.title,
        "direction": "文化创意",
        "stage": "方案征集",
        "introduction": "希望把校园地标与校训元素变成同学们愿意收藏的文创周边。",
        "idea_stage": False,
        "goal": "确定一套主视觉并完成首批样品的打样清单。",
        "initial_plan": "两周内完成三版草图评审，再定稿一版主视觉。",
        "role_name": "视觉设计伙伴",
        "headcount": 1,
        "duties": "参与主视觉延展、活动海报与周边图案设计。",
        "requirements": "有基础排版或插画能力，愿意参与两次评审。",
        "time_commitment": "每周约 5 小时",
        "beginner_friendly": False,
        "deadline_at": None,
        "contacts": [{"channel": "QQ", "value": "123456789"}],
    }
    await _seed_recruitment(
        session,
        key="campus-visual-role",
        project=project_b,
        fields=visual_recruitment,
        deadline_at=when + timedelta(days=21),
        now=when,
    )

    await _seed_talent(
        session,
        key="data-analyst",
        owner=student_c,
        tags=tags[:2],
        fields={
            "name": "周明轩",
            "faculty": "计算机学院",
            "grade": "2024级",
            "introduction": (
                "关注教育数据与学习体验，愿意把真实校园问题做成可用的产品。"
            ),
            "advantages": "熟悉 Python 数据分析与前端可视化，有课程项目协作经验。",
            "skill_notes": "数据处理、可视化、需求调研",
            "cooperation_direction": "教育科技 / 校园服务工具",
            "desired_roles": "数据分析、前端开发",
            "weekly_hours": 8,
            "work_mode": "EITHER",
            "cooperation_state": "LOOKING",
            "experience": "参与过校级学习行为调研项目，负责问卷数据清洗与图表展示。",
            "links": [
                {"title": "作品集示例", "url": "https://example.edu/demo/portfolio"}
            ],
        },
        contacts=[{"channel": "WECHAT", "value": "campus_demo_02"}],
        now=when,
    )
    await _seed_talent(
        session,
        key="designer",
        owner=student_d,
        tags=tags[1:],
        fields={
            "name": "许嘉宁",
            "faculty": "美术学院",
            "grade": "2023级",
            "introduction": "喜欢把校园故事转成视觉语言，做过活动主视觉与文创小物。",
            "advantages": "手绘与排版基础扎实，能快速产出可评审的视觉草案。",
            "skill_notes": "视觉设计、用户访谈、活动策划",
            "cooperation_direction": "校园文创 / 品牌与活动视觉",
            "desired_roles": "视觉设计、用户研究",
            "weekly_hours": 6,
            "work_mode": "OFFLINE",
            "cooperation_state": "OPEN_TO_OPPORTUNITIES",
            "experience": "参与迎新活动视觉设计，作品入选院系年度展。",
            "links": [],
        },
        contacts=[{"channel": "WECHAT", "value": "campus_demo_03"}],
        now=when,
    )

    return {"projects": 2, "achievements": 2, "recruitments": 2, "talents": 2}


async def main() -> None:
    settings = get_settings()
    engine = create_async_engine(settings.database_url)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with maker() as session:
        counts = await seed(session)
        await session.commit()
    await engine.dispose()
    if counts["projects"] == 0:
        print("innovation demo content already seeded — nothing to do")
        return
    print(
        "seeded innovation content: "
        f"{counts['projects']} projects, {counts['achievements']} achievements, "
        f"{counts['recruitments']} recruitments, {counts['talents']} talents"
    )


if __name__ == "__main__":
    asyncio.run(main())
