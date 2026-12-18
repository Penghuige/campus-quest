# backend/app/modules/submissions/claim_locking.py
"""Canonical submission -> claim lock preamble (ADR 0003).

The reward-lock and human-review services both act on a submission's
claim and must acquire locks in the global user -> claim order before
re-reading rows under the claim lock. Keeping that preamble in one
place makes the lock order a single contract instead of duplicated SQL
that could drift between the two services.
"""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.directory import lock_user_for_update
from app.modules.submissions.models import Submission
from app.modules.submissions.validation_service import SubmissionNotFoundError
from app.modules.tasks.models import AssignmentClaim

__all__ = ["lock_claim_for_submission_update"]


async def lock_claim_for_submission_update(
    db: AsyncSession, submission_id: UUID
) -> AssignmentClaim:
    """Lock the owning user row, then the submission's claim row.

    A lock-free anchor read resolves ``claim_id`` and ``user_id``; the
    user row is locked first (global user -> claim order), and the
    claim is re-read under ``FOR UPDATE`` with ``populate_existing`` so
    callers judge freshly committed state. Missing submissions raise
    the validation service's ``SubmissionNotFoundError``.
    """
    anchor = (
        await db.execute(
            select(Submission.claim_id, AssignmentClaim.user_id)
            .join(AssignmentClaim, AssignmentClaim.id == Submission.claim_id)
            .where(Submission.id == submission_id)
        )
    ).one_or_none()
    if anchor is None:
        raise SubmissionNotFoundError(submission_id)
    await lock_user_for_update(db, anchor.user_id)
    claim = await db.scalar(
        select(AssignmentClaim)
        .where(AssignmentClaim.id == anchor.claim_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    assert claim is not None  # submissions.claim_id FK
    return claim
