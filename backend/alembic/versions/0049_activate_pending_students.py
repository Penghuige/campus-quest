"""Activate existing PENDING_APPROVAL accounts (approval disabled)."""

from sqlalchemy import text

from alembic import op

revision = "0049_activate_pending_students"
down_revision = "0048_mentor_notifications"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        text("UPDATE users SET status = 'ACTIVE' WHERE status = 'PENDING_APPROVAL'")
    )


def downgrade() -> None:
    # Data-only forward migration: the original statuses are not recorded,
    # so downgrade leaves every account ACTIVE rather than guessing.
    pass
