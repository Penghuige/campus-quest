"""Read-only mentor directory queries."""

from uuid import UUID

from sqlalchemy import Select, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.error_codes import ErrorCode
from app.core.errors import BusinessError
from app.modules.innovation.mentor_models import MentorProfile
from app.modules.innovation.mentor_schemas import (
    MentorDetail,
    MentorListResponse,
    MentorQuery,
    MentorSummary,
)


def _pattern(value: str) -> str:
    return (
        "%" + value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    )


class MentorService:
    """Directory reads only; publishing lives with the operations side."""

    def visible(self) -> Select[tuple[MentorProfile]]:
        return select(MentorProfile).where(MentorProfile.is_published.is_(True))

    async def list_visible(
        self, db: AsyncSession, *, query: MentorQuery
    ) -> MentorListResponse:
        statement = self.visible()
        if query.q:
            pattern = _pattern(query.q)
            statement = statement.where(
                or_(
                    *(
                        column.ilike(pattern, escape="\\")
                        for column in (
                            MentorProfile.name,
                            MentorProfile.faculty,
                            MentorProfile.title,
                            MentorProfile.research_direction,
                            MentorProfile.guidance_topics,
                            MentorProfile.introduction,
                        )
                    )
                )
            )
        if query.faculty:
            statement = statement.where(MentorProfile.faculty == query.faculty)
        if query.title:
            statement = statement.where(MentorProfile.title == query.title)
        if query.guidance_state:
            statement = statement.where(
                MentorProfile.guidance_state.in_(query.guidance_state)
            )
        if query.work_mode:
            statement = statement.where(MentorProfile.work_mode.in_(query.work_mode))
        if query.min_weekly_hours:
            statement = statement.where(
                MentorProfile.weekly_hours >= query.min_weekly_hours
            )
        for tag in query.tag:
            statement = statement.where(MentorProfile.tags.contains([tag]))
        total = await db.scalar(select(func.count()).select_from(statement.subquery()))
        rows = (
            (
                await db.execute(
                    statement.order_by(MentorProfile.name.asc(), MentorProfile.id.asc())
                    .limit(query.limit)
                    .offset(query.offset)
                )
            )
            .scalars()
            .all()
        )
        return MentorListResponse(
            items=[_summary(row) for row in rows],
            total=total or 0,
            limit=query.limit,
            offset=query.offset,
        )

    async def get_visible(self, db: AsyncSession, *, mentor_id: UUID) -> MentorDetail:
        row = (
            await db.execute(self.visible().where(MentorProfile.id == mentor_id))
        ).scalar_one_or_none()
        if row is None:
            raise BusinessError(
                ErrorCode.NOT_FOUND, "导师不存在或已停止展示", status_code=404
            )
        return MentorDetail(
            **_summary(row).model_dump(),
            introduction=row.introduction,
            guidance_topics=row.guidance_topics,
            mentoring_notes=row.mentoring_notes,
            achievements=row.achievements,
            office_hours=row.office_hours,
            has_public_materials=row.has_public_materials,
        )


def _summary(row: MentorProfile) -> MentorSummary:
    return MentorSummary(
        id=row.id,
        name=row.name,
        faculty=row.faculty,
        title=row.title,
        research_direction=row.research_direction,
        guidance_state=row.guidance_state,
        work_mode=row.work_mode,
        weekly_hours=row.weekly_hours,
        tags=row.tags,
    )
