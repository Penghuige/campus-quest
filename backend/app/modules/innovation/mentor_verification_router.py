"""Teacher mentor profile, certification submission, and ADMIN decisions."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request

from app.core.clock import Clock
from app.modules.audit.context import AuditContext
from app.modules.identity.admin_router import require_management_network_from_store
from app.modules.identity.dependencies import (
    get_business_clock,
    require_admin_actor,
)
from app.modules.identity.events import Actor
from app.modules.innovation.dependencies import Database, Teacher, _private_response
from app.modules.innovation.mentor_schemas import (
    MentorApplicationDetail,
    MentorApplicationQueue,
    MentorApplicationState,
    MentorApplicationSubmit,
    MentorDecision,
    MentorProfileSave,
    MentorProfileState,
    MentorRejection,
)
from app.modules.innovation.mentor_verification_service import (
    MentorVerificationService,
)

profile_router = APIRouter(
    prefix="/ie/me/mentor-profile",
    tags=["innovation mentor profile"],
    dependencies=[Depends(_private_response)],
)
application_router = APIRouter(
    prefix="/ie/me/mentor-applications",
    tags=["innovation mentor applications"],
    dependencies=[Depends(_private_response)],
)
admin_router = APIRouter(
    prefix="/admin/ie/mentor-applications",
    tags=["innovation mentor applications admin"],
    dependencies=[
        Depends(require_admin_actor),
        Depends(require_management_network_from_store),
        Depends(_private_response),
    ],
)
Admin = Annotated[Actor, Depends(require_admin_actor)]


def get_mentor_verification_service(
    clock: Annotated[Clock, Depends(get_business_clock)],
) -> MentorVerificationService:
    return MentorVerificationService(clock=clock)


Service = Annotated[MentorVerificationService, Depends(get_mentor_verification_service)]


@profile_router.get("", response_model=MentorProfileState)
async def read_owned(
    db: Database, actor: Teacher, service: Service
) -> MentorProfileState:
    return await service.read_owned(db, actor=actor)


@profile_router.put("", response_model=MentorProfileState)
async def save(
    payload: MentorProfileSave,
    request: Request,
    db: Database,
    actor: Teacher,
    service: Service,
) -> MentorProfileState:
    return await service.save(
        db, actor=actor, payload=payload, context=AuditContext.from_request(request)
    )


@application_router.post("", response_model=MentorApplicationState)
async def submit(
    payload: MentorApplicationSubmit,
    request: Request,
    db: Database,
    actor: Teacher,
    service: Service,
) -> MentorApplicationState:
    return await service.submit(
        db, actor=actor, payload=payload, context=AuditContext.from_request(request)
    )


@admin_router.get("", response_model=MentorApplicationQueue)
async def queue(
    request: Request,
    db: Database,
    actor: Admin,
    service: Service,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> MentorApplicationQueue:
    return await service.queue(
        db,
        actor=actor,
        limit=limit,
        offset=offset,
        context=AuditContext.from_request(request),
    )


@admin_router.get("/{user_id}", response_model=MentorApplicationDetail)
async def reveal(
    user_id: UUID, request: Request, db: Database, actor: Admin, service: Service
) -> MentorApplicationDetail:
    return await service.reveal(
        db, actor=actor, user_id=user_id, context=AuditContext.from_request(request)
    )


@admin_router.post("/{user_id}/approve", response_model=MentorApplicationState)
async def approve(
    user_id: UUID,
    payload: MentorDecision,
    request: Request,
    db: Database,
    actor: Admin,
    service: Service,
) -> MentorApplicationState:
    return await service.approve(
        db,
        actor=actor,
        user_id=user_id,
        payload=payload,
        context=AuditContext.from_request(request),
    )


@admin_router.post("/{user_id}/reject", response_model=MentorApplicationState)
async def reject(
    user_id: UUID,
    payload: MentorRejection,
    request: Request,
    db: Database,
    actor: Admin,
    service: Service,
) -> MentorApplicationState:
    return await service.reject(
        db,
        actor=actor,
        user_id=user_id,
        payload=payload,
        context=AuditContext.from_request(request),
    )
