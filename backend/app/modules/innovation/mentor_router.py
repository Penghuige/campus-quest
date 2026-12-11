"""Public mentor directory (read-only)."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.modules.innovation.dependencies import (
    Database,
    Viewer,
    _private_response,
)
from app.modules.innovation.mentor_schemas import (
    MentorDetail,
    MentorListResponse,
    MentorQuery,
)
from app.modules.innovation.mentor_service import MentorService

router = APIRouter(
    prefix="/ie/mentors",
    tags=["innovation public mentors"],
    dependencies=[Depends(_private_response)],
)


def get_mentor_service() -> MentorService:
    return MentorService()


Service = Annotated[MentorService, Depends(get_mentor_service)]


@router.get("", response_model=MentorListResponse)
async def list_mentors(
    db: Database,
    actor: Viewer,
    service: Service,
    query: Annotated[MentorQuery, Query()],
) -> MentorListResponse:
    return await service.list_visible(db, query=query)


@router.get("/{mentor_id}", response_model=MentorDetail)
async def mentor_detail(
    mentor_id: UUID, db: Database, actor: Viewer, service: Service
) -> MentorDetail:
    return await service.get_visible(db, mentor_id=mentor_id)
