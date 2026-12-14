"""Mentor directory, teacher-owned drafts and certification applications.

``ie_mentors`` is the published projection every student surface reads; a
teacher-owned row carries ``user_id`` + ``verified_at`` while the seeded
demo rows keep both NULL. Contact data (phone/e-mail/student number)
never lives here or in any transport payload.

``ie_mentor_profiles`` is the teacher's private draft (one row per user,
optimistic ``version``). ``ie_mentor_applications`` freezes a submission
snapshot: only an ADMIN decision changes its status, the reviewer can
never be the applicant, and the partial unique index allows at most one
PENDING application per teacher.
"""

from datetime import datetime
from typing import Literal
from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class MentorProfile(Base):
    __tablename__ = "ie_mentors"
    __table_args__ = (
        CheckConstraint(
            "guidance_state IN ('OPEN_FOR_MENTORING','LIMITED','NOT_ACCEPTING')",
            name="state_valid",
        ),
        CheckConstraint(
            "work_mode IN ('ONLINE','OFFLINE','EITHER')", name="mode_valid"
        ),
        CheckConstraint("weekly_hours BETWEEN 0 AND 40", name="hours_valid"),
        CheckConstraint("jsonb_typeof(tags) = 'array'", name="tags_array"),
        CheckConstraint(
            "(user_id IS NULL AND verified_at IS NULL) OR "
            "(user_id IS NOT NULL AND verified_at IS NOT NULL)",
            name="owner_verified",
        ),
        UniqueConstraint("user_id", name="uq_ie_mentors_user_id"),
        Index("ix_ie_mentors_published_name", "is_published", "name"),
    )
    id: Mapped[UUID] = mapped_column(
        primary_key=True, server_default=text("gen_random_uuid()")
    )
    user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    name: Mapped[str] = mapped_column(String(50))
    faculty: Mapped[str] = mapped_column(String(100))
    title: Mapped[str] = mapped_column(String(20))
    research_direction: Mapped[str] = mapped_column(String(200))
    introduction: Mapped[str] = mapped_column(Text)
    guidance_topics: Mapped[str] = mapped_column(Text)
    mentoring_notes: Mapped[str] = mapped_column(Text)
    achievements: Mapped[str] = mapped_column(Text)
    office_hours: Mapped[str] = mapped_column(String(100))
    weekly_hours: Mapped[int] = mapped_column(Integer)
    work_mode: Mapped[str] = mapped_column(String(16))
    guidance_state: Mapped[str] = mapped_column(String(24))
    tags: Mapped[list[str]] = mapped_column(JSONB)
    has_public_materials: Mapped[bool] = mapped_column(Boolean)
    is_published: Mapped[bool] = mapped_column(Boolean)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class MentorProfileDraft(Base):
    """The teacher's private, editable mentor profile (one row per user)."""

    __tablename__ = "ie_mentor_profiles"
    __table_args__ = (
        CheckConstraint(
            "guidance_state IN ('OPEN_FOR_MENTORING','LIMITED','NOT_ACCEPTING')",
            name="state_valid",
        ),
        CheckConstraint(
            "work_mode IN ('ONLINE','OFFLINE','EITHER')", name="mode_valid"
        ),
        CheckConstraint("weekly_hours BETWEEN 0 AND 40", name="hours_valid"),
        CheckConstraint("jsonb_typeof(tags) = 'array'", name="tags_array"),
        CheckConstraint("version > 0", name="version_positive"),
    )

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    name: Mapped[str] = mapped_column(String(50))
    faculty: Mapped[str] = mapped_column(String(100))
    title: Mapped[str] = mapped_column(String(20))
    research_direction: Mapped[str] = mapped_column(String(200))
    introduction: Mapped[str] = mapped_column(Text)
    guidance_topics: Mapped[str] = mapped_column(Text)
    mentoring_notes: Mapped[str] = mapped_column(Text)
    achievements: Mapped[str] = mapped_column(Text)
    office_hours: Mapped[str] = mapped_column(String(100))
    weekly_hours: Mapped[int] = mapped_column(Integer)
    work_mode: Mapped[str] = mapped_column(String(16))
    guidance_state: Mapped[str] = mapped_column(String(24))
    tags: Mapped[list[str]] = mapped_column(JSONB)
    has_public_materials: Mapped[bool] = mapped_column(Boolean)
    version: Mapped[int] = mapped_column(Integer, server_default=text("1"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class MentorApplication(Base):
    """One immutable submission snapshot; an ADMIN decision transitions it."""

    __tablename__ = "ie_mentor_applications"
    __table_args__ = (
        CheckConstraint(
            "status IN ('PENDING','APPROVED','REJECTED')", name="status_valid"
        ),
        CheckConstraint(
            "version > 0 AND profile_version > 0", name="versions_positive"
        ),
        CheckConstraint(
            "(status = 'PENDING' AND reviewed_at IS NULL AND reviewed_by IS NULL) OR "
            "(status IN ('APPROVED','REJECTED') AND reviewed_at IS NOT NULL "
            "AND reviewed_by IS NOT NULL)",
            name="decision_consistent",
        ),
        CheckConstraint(
            "status <> 'REJECTED' OR "
            "(review_comment IS NOT NULL AND btrim(review_comment) <> '')",
            name="rejection_comment",
        ),
        CheckConstraint(
            "reviewed_by IS NULL OR reviewed_by <> user_id",
            name="reviewer_distinct",
        ),
        CheckConstraint(
            "guidance_state IN ('OPEN_FOR_MENTORING','LIMITED','NOT_ACCEPTING')",
            name="state_valid",
        ),
        CheckConstraint(
            "work_mode IN ('ONLINE','OFFLINE','EITHER')", name="mode_valid"
        ),
        CheckConstraint("weekly_hours BETWEEN 0 AND 40", name="hours_valid"),
        CheckConstraint("jsonb_typeof(tags) = 'array'", name="tags_array"),
        Index(
            "uq_ie_mentor_applications_pending_user",
            "user_id",
            unique=True,
            postgresql_where=text("status = 'PENDING'"),
        ),
        Index(
            "ix_ie_mentor_applications_status_requested",
            "status",
            "requested_at",
            "id",
        ),
        Index(
            "ix_ie_mentor_applications_user_requested",
            "user_id",
            text("requested_at DESC"),
            text("id DESC"),
        ),
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True, server_default=text("gen_random_uuid()")
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    status: Mapped[Literal["PENDING", "APPROVED", "REJECTED"]] = mapped_column(
        String(16)
    )
    version: Mapped[int] = mapped_column(Integer)
    profile_version: Mapped[int] = mapped_column(Integer)
    name: Mapped[str] = mapped_column(String(50))
    faculty: Mapped[str] = mapped_column(String(100))
    title: Mapped[str] = mapped_column(String(20))
    research_direction: Mapped[str] = mapped_column(String(200))
    introduction: Mapped[str] = mapped_column(Text)
    guidance_topics: Mapped[str] = mapped_column(Text)
    mentoring_notes: Mapped[str] = mapped_column(Text)
    achievements: Mapped[str] = mapped_column(Text)
    office_hours: Mapped[str] = mapped_column(String(100))
    weekly_hours: Mapped[int] = mapped_column(Integer)
    work_mode: Mapped[str] = mapped_column(String(16))
    guidance_state: Mapped[str] = mapped_column(String(24))
    tags: Mapped[list[str]] = mapped_column(JSONB)
    has_public_materials: Mapped[bool] = mapped_column(Boolean)
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewed_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    review_comment: Mapped[str | None] = mapped_column(Text)
