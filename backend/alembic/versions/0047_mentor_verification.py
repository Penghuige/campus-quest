"""Teacher-owned mentor profiles, certification applications, public projection link."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0047_mentor_verification"
down_revision = "0046_mentors"
branch_labels = None
depends_on = None


def _snapshot_columns() -> list[sa.Column]:
    """The public directory fields a teacher fills in and an application freezes."""

    return [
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
    ]


def _snapshot_checks(prefix: str) -> list[sa.CheckConstraint]:
    return [
        sa.CheckConstraint(
            "guidance_state IN ('OPEN_FOR_MENTORING','LIMITED','NOT_ACCEPTING')",
            name=op.f(f"ck_{prefix}_state_valid"),
        ),
        sa.CheckConstraint(
            "work_mode IN ('ONLINE','OFFLINE','EITHER')",
            name=op.f(f"ck_{prefix}_mode_valid"),
        ),
        sa.CheckConstraint(
            "weekly_hours BETWEEN 0 AND 40", name=op.f(f"ck_{prefix}_hours_valid")
        ),
        sa.CheckConstraint(
            "jsonb_typeof(tags) = 'array'", name=op.f(f"ck_{prefix}_tags_array")
        ),
    ]


def upgrade() -> None:
    op.create_table(
        "ie_mentor_profiles",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        *_snapshot_columns(),
        sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "version > 0", name=op.f("ck_ie_mentor_profiles_version_positive")
        ),
        *_snapshot_checks("ie_mentor_profiles"),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_ie_mentor_profiles_user_id_users"),
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_ie_mentor_profiles")),
    )

    op.create_table(
        "ie_mentor_applications",
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("profile_version", sa.Integer(), nullable=False),
        *_snapshot_columns(),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reviewed_by", sa.Uuid(), nullable=True),
        sa.Column("review_comment", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "status IN ('PENDING','APPROVED','REJECTED')",
            name=op.f("ck_ie_mentor_applications_status_valid"),
        ),
        sa.CheckConstraint(
            "version > 0 AND profile_version > 0",
            name=op.f("ck_ie_mentor_applications_versions_positive"),
        ),
        sa.CheckConstraint(
            "(status = 'PENDING' AND reviewed_at IS NULL AND reviewed_by IS NULL) OR "
            "(status IN ('APPROVED','REJECTED') AND reviewed_at IS NOT NULL "
            "AND reviewed_by IS NOT NULL)",
            name=op.f("ck_ie_mentor_applications_decision_consistent"),
        ),
        sa.CheckConstraint(
            "status <> 'REJECTED' OR "
            "(review_comment IS NOT NULL AND btrim(review_comment) <> '')",
            name=op.f("ck_ie_mentor_applications_rejection_comment"),
        ),
        sa.CheckConstraint(
            "reviewed_by IS NULL OR reviewed_by <> user_id",
            name=op.f("ck_ie_mentor_applications_reviewer_distinct"),
        ),
        *_snapshot_checks("ie_mentor_applications"),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_ie_mentor_applications_user_id_users"),
        ),
        sa.ForeignKeyConstraint(
            ["reviewed_by"],
            ["users.id"],
            name=op.f("fk_ie_mentor_applications_reviewed_by_users"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ie_mentor_applications")),
    )
    op.create_index(
        "uq_ie_mentor_applications_pending_user",
        "ie_mentor_applications",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("status = 'PENDING'"),
    )
    op.create_index(
        "ix_ie_mentor_applications_status_requested",
        "ie_mentor_applications",
        ["status", "requested_at", "id"],
        unique=False,
    )
    op.create_index(
        "ix_ie_mentor_applications_user_requested",
        "ie_mentor_applications",
        ["user_id", sa.text("requested_at DESC"), sa.text("id DESC")],
        unique=False,
    )

    op.add_column("ie_mentors", sa.Column("user_id", sa.Uuid(), nullable=True))
    op.add_column(
        "ie_mentors",
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_unique_constraint(
        op.f("uq_ie_mentors_user_id"), "ie_mentors", ["user_id"]
    )
    op.create_foreign_key(
        op.f("fk_ie_mentors_user_id_users"),
        "ie_mentors",
        "users",
        ["user_id"],
        ["id"],
    )
    op.create_check_constraint(
        op.f("ck_ie_mentors_owner_verified"),
        "ie_mentors",
        "(user_id IS NULL AND verified_at IS NULL) OR "
        "(user_id IS NOT NULL AND verified_at IS NOT NULL)",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("ck_ie_mentors_owner_verified"), "ie_mentors", type_="check"
    )
    op.drop_constraint(
        op.f("fk_ie_mentors_user_id_users"), "ie_mentors", type_="foreignkey"
    )
    op.drop_constraint(op.f("uq_ie_mentors_user_id"), "ie_mentors", type_="unique")
    op.drop_column("ie_mentors", "verified_at")
    op.drop_column("ie_mentors", "user_id")

    op.drop_index(
        "ix_ie_mentor_applications_user_requested",
        table_name="ie_mentor_applications",
    )
    op.drop_index(
        "ix_ie_mentor_applications_status_requested",
        table_name="ie_mentor_applications",
    )
    op.drop_index(
        "uq_ie_mentor_applications_pending_user",
        table_name="ie_mentor_applications",
    )
    op.drop_table("ie_mentor_applications")
    op.drop_table("ie_mentor_profiles")
