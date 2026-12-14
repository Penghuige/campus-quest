"""Published mentor directory."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0046_mentors"
down_revision = "0045_recruitment_notifications"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ie_mentors",
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column("name", sa.String(length=50), nullable=False),
        sa.Column("faculty", sa.String(length=100), nullable=False),
        sa.Column("title", sa.String(length=20), nullable=False),
        sa.Column("research_direction", sa.String(length=200), nullable=False),
        sa.Column("introduction", sa.Text(), nullable=False),
        sa.Column("guidance_topics", sa.Text(), nullable=False),
        sa.Column("mentoring_notes", sa.Text(), nullable=False),
        sa.Column("achievements", sa.Text(), nullable=False),
        sa.Column("office_hours", sa.String(length=100), nullable=False),
        sa.Column("weekly_hours", sa.Integer(), nullable=False),
        sa.Column("work_mode", sa.String(length=16), nullable=False),
        sa.Column("guidance_state", sa.String(length=24), nullable=False),
        sa.Column("tags", postgresql.JSONB(), nullable=False),
        sa.Column("has_public_materials", sa.Boolean(), nullable=False),
        sa.Column(
            "is_published", sa.Boolean(), nullable=False, server_default=sa.true()
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "guidance_state IN ('OPEN_FOR_MENTORING','LIMITED','NOT_ACCEPTING')",
            name=op.f("ck_ie_mentors_state_valid"),
        ),
        sa.CheckConstraint(
            "work_mode IN ('ONLINE','OFFLINE','EITHER')",
            name=op.f("ck_ie_mentors_mode_valid"),
        ),
        sa.CheckConstraint(
            "weekly_hours BETWEEN 0 AND 40", name=op.f("ck_ie_mentors_hours_valid")
        ),
        sa.CheckConstraint(
            "jsonb_typeof(tags) = 'array'", name=op.f("ck_ie_mentors_tags_array")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ie_mentors")),
    )
    op.create_index(
        "ix_ie_mentors_published_name",
        "ie_mentors",
        ["is_published", "name"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_ie_mentors_published_name", table_name="ie_mentors")
    op.drop_table("ie_mentors")
