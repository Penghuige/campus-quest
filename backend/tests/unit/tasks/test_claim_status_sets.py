# backend/tests/unit/tasks/test_claim_status_sets.py
"""Canonical claim-status families: one authority, partition invariants."""

from __future__ import annotations

from app.modules.audit import repair_service
from app.modules.notifications import deadline_scheduler
from app.modules.submissions import (
    review_service,
    reward_lock_service,
    upload_service,
    validation_service,
)
from app.modules.tasks import abandon_service, claim_service
from app.modules.tasks.enums import (
    ACTIONABLE_CLAIM_STATUSES,
    ACTIVE_CLAIM_STATUSES,
    TERMINAL_CLAIM_STATUSES,
    ClaimStatus,
)


def test_canonical_sets_partition_the_claim_status_enum() -> None:
    active = set(ACTIVE_CLAIM_STATUSES)
    actionable = set(ACTIONABLE_CLAIM_STATUSES)
    terminal = set(TERMINAL_CLAIM_STATUSES)
    all_statuses = set(ClaimStatus)

    assert active | terminal == all_statuses
    assert active & terminal == set()
    assert actionable <= active
    assert actionable == {ClaimStatus.CLAIMED, ClaimStatus.REVISION_REQUIRED}
    assert actionables_are_disjoint_from_terminal(actionable, terminal)


def actionables_are_disjoint_from_terminal(
    actionable: set[ClaimStatus], terminal: set[ClaimStatus]
) -> bool:
    return actionable & terminal == set()


def test_feature_modules_share_the_canonical_tuples() -> None:
    """Every former local declaration is now the same canonical object."""
    assert claim_service.ACTIVE_CLAIM_STATUSES is ACTIVE_CLAIM_STATUSES
    assert claim_service.QUOTA_OCCUPYING_STATUSES is ACTIONABLE_CLAIM_STATUSES
    assert claim_service.EXPIRY_ACTIONABLE_STATUSES is ACTIONABLE_CLAIM_STATUSES
    assert claim_service.TERMINAL_CLAIM_STATUSES is TERMINAL_CLAIM_STATUSES
    assert abandon_service.ABANDONABLE_STATUSES is ACTIONABLE_CLAIM_STATUSES
    assert upload_service.SUBMITTABLE_STATUSES is ACTIONABLE_CLAIM_STATUSES
    assert validation_service.ACTIONABLE_CLAIM_STATUSES is ACTIONABLE_CLAIM_STATUSES
    assert reward_lock_service.TERMINAL_CLAIM_STATUSES is TERMINAL_CLAIM_STATUSES
    assert review_service.TERMINAL_CLAIM_STATUSES is TERMINAL_CLAIM_STATUSES
    assert (
        frozenset({ClaimStatus.ABANDONED, ClaimStatus.EXPIRED})
        == repair_service._RELEASE_TERMINAL_CLAIM_STATUSES
    )


def test_notification_string_sets_match_the_canonical_families() -> None:
    """The scheduler keeps strings to avoid a runtime tasks import; its
    sets must still be the canonical union (not a third definition)."""
    assert (
        frozenset(status.value for status in ACTIONABLE_CLAIM_STATUSES)
        == deadline_scheduler.ACTIONABLE_CLAIM_STATUSES
    )
    assert frozenset(status.value for status in ClaimStatus) == (
        deadline_scheduler.ACTIONABLE_CLAIM_STATUSES
        | deadline_scheduler.SUPPRESSED_CLAIM_STATUSES
    )
