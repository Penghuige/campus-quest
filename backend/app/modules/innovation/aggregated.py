"""The innovation module's single mount point for app/main.py.

Batch 1 carries the talent family; batch 2 appends the project library
(drafts, owner profile, qualification, operations grants). Later batches
extend the same aggregate. main.py mounts this exactly once (the
boundary covenant's aggregate-entry rule): every sub-router keeps its
own ``/ie/...`` or ``/admin/ie/...`` prefixes and tags, so the URL
surface is byte-identical to mounting them individually. Deliberately
NOT in ``__init__`` — see that module's docstring for the cycle.
"""

from fastapi import APIRouter

from app.modules.innovation import (
    achievement_router,
    evidence_router,
    mentor_router,
    mentor_verification_router,
    operations_router,
    owner_router,
    public_achievement_router,
    public_recruitment_router,
    public_talent_router,
    qualification_router,
    recruitment_router,
    review_operations_router,
    review_router,
    stats_router,
    talent_file_router,
    talent_router,
)
from app.modules.innovation import (
    router as project_drafts_router,
)

router = APIRouter()
router.include_router(talent_router.router)
router.include_router(talent_file_router.router)
router.include_router(public_talent_router.router)
router.include_router(mentor_router.router)
router.include_router(project_drafts_router.router)
router.include_router(owner_router.router)
router.include_router(qualification_router.self_router)
router.include_router(qualification_router.admin_router)
router.include_router(mentor_verification_router.profile_router)
router.include_router(mentor_verification_router.application_router)
router.include_router(mentor_verification_router.admin_router)
router.include_router(operations_router.admin_router)
router.include_router(operations_router.student_router)
router.include_router(achievement_router.router)
router.include_router(evidence_router.router)
router.include_router(review_router.router)
router.include_router(review_operations_router.router)
router.include_router(public_achievement_router.router)
router.include_router(recruitment_router.router)
router.include_router(public_recruitment_router.router)
router.include_router(stats_router.router)
