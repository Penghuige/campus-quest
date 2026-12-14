"""Read-only catalogue counts for the admin dashboard.

The counts reuse the public visibility queries so the dashboard's totals
always match what students and teachers actually see in the directories.
No identities, contacts or object keys leave this service.
"""

from sqlalchemy import String, Uuid, column, func, select, table
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import Clock
from app.modules.innovation.mentor_models import MentorProfile
from app.modules.innovation.public_achievement_service import PublicAchievementService
from app.modules.innovation.public_project_service import PublicProjectService
from app.modules.innovation.recruitment_schemas import PublicProjectFilters
from app.modules.innovation.talent_models import TalentProfile, TalentRevision

_USERS = table(
    "users", column("id", Uuid), column("role", String), column("status", String)
)


async def catalogue_counts(db: AsyncSession, *, clock: Clock) -> dict[str, int]:
    projects = await db.scalar(
        select(func.count()).select_from(
            PublicProjectService(clock=clock).query(PublicProjectFilters()).subquery()
        )
    )
    mentors = await db.scalar(
        select(func.count())
        .select_from(MentorProfile)
        .where(MentorProfile.is_published.is_(True))
    )
    talents = await db.scalar(
        select(func.count())
        .select_from(TalentProfile)
        .join(TalentRevision, TalentRevision.id == TalentProfile.public_revision_id)
        .join(_USERS, _USERS.c.id == TalentProfile.owner_user_id)
        .where(
            TalentProfile.visibility == "VISIBLE",
            TalentProfile.moderation_state == "NORMAL",
            _USERS.c.role == "STUDENT",
            _USERS.c.status == "ACTIVE",
        )
    )
    achievements = await db.scalar(
        select(func.count()).select_from(PublicAchievementService._query().subquery())
    )
    return {
        "projects": int(projects or 0),
        "mentors": int(mentors or 0),
        "talents": int(talents or 0),
        "achievements": int(achievements or 0),
    }
