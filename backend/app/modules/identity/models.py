# backend/app/modules/identity/models.py
"""Identity persistence models (spec §5, §35; invariants §31.1-31.2).

Design decisions:

- Enum-like columns (`role`, `status`) are VARCHAR with explicitly named
  CHECK constraints, not PostgreSQL native enums: adding a member later is a
  constraint swap instead of an `ALTER TYPE`, and the CHECK still keeps
  invalid values out at the database boundary (backend-engineering §8). The
  short constraint names compose with the naming convention in
  `app.db.base` into `ck_users_role` / `ck_users_status` /
  `ck_staff_invitations_role`.
- `username` (student number) is VARCHAR and is never converted to an
  integer: leading zeros must survive (spec §5.2). The 64-character bound is
  an unbounded-input guard only; the configurable 6-20 digit rule for
  students is application validation (`validation.py`), as is the whitelist
  hit.
- `phone_e164` is nullable with a partial unique index
  (`WHERE phone_e164 IS NOT NULL`): a STUDENT sits in PENDING_PHONE before
  the OTP flow binds a phone, and staff accounts may carry no phone at all,
  while every bound phone stays globally unique (spec §5.4, §31.2). "an
  ACTIVE student must have a phone" is a service rule; the column cannot be
  NOT NULL without breaking the PENDING_PHONE state.
- `email_normalized` is nullable with a partial unique index: V1 uses global
  uniqueness for non-null normalized emails, and unbound (NULL) emails never
  collide (spec §5.5).
- Refresh rotation detection: `user_sessions.replaced_by` points at the
  successor session, so a presented refresh token whose session was already
  replaced is detected as reuse without a denormalized flag or timestamp
  guess (spec §5.6).
- 2FA state lives in `totp_credentials` only (one row per user;
  `confirmed_at IS NOT NULL` means enabled). There is deliberately no
  `two_factor_enabled` column on `users`: two sources of truth could drift.
- `display_honor_id` (migration 0008) points at the rankings module's
  `honors` table: the one honor the user chose to display (spec §18). It
  is a plain nullable pointer — ownership (a matching `user_honors` row)
  is `rankings.honor_service.set_display_honor`'s rule, not a composite
  FK — and identity never imports the rankings models: the display
  title is resolved through a typed Core light table in `directory.py`
  (the tasks module's `_USERS_LOCK` seam, mirrored).
- No ORM relationships are declared yet; navigation joins arrive with the
  services that need them (backend-engineering §8).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class User(Base):
    """Account row shared by students and staff (spec §5.2-5.7)."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "role IN ('STUDENT', 'TEACHER', 'ADMIN')",
            name="role",
        ),
        CheckConstraint(
            "status IN ("
            "'PENDING_PHONE', 'ACTIVE', 'SUSPENDED', 'BANNED', "
            "'PENDING_APPROVAL')",
            name="status",
        ),
        Index(
            "uq_users_phone_e164",
            "phone_e164",
            unique=True,
            postgresql_where=text("phone_e164 IS NOT NULL"),
        ),
        Index(
            "uq_users_email_normalized",
            "email_normalized",
            unique=True,
            postgresql_where=text("email_normalized IS NOT NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(
        server_default=text("gen_random_uuid()"), primary_key=True
    )
    username: Mapped[str] = mapped_column(String(64), unique=True)
    # Nullable since migration 0028 (V1.1 §2.3): a TEACHER accepting an
    # invitation may set no password — the email code is then the only
    # login channel. The ORM annotation MUST track the column or the
    # next autogenerate would emit a "drift fix" back to NOT NULL
    # (final review F3).
    password_hash: Mapped[str | None] = mapped_column(String(255))
    nickname: Mapped[str] = mapped_column(String(255))
    # The avatar's object-storage key (spec amendment D1), or NULL when
    # the account shows the frontend's generated-initial default. The
    # key is storage-plumbing only: never in any DTO, log, or DOM — the
    # display path is the /users/{id}/avatar byte proxy (D3).
    avatar_object_key: Mapped[str | None] = mapped_column(Text)
    phone_e164: Mapped[str | None] = mapped_column(String(32))
    email_normalized: Mapped[str | None] = mapped_column(String(320))
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    role: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16))
    # The admin verdict on a PENDING_APPROVAL account (V1.1 spec
    # 2026-10-16 §2): set on approve/reject, NULL before and for every
    # pre-approval-era row.
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rejected_reason: Mapped[str | None] = mapped_column(String(255))
    # The user's chosen display honor (spec §18; the honors table is
    # rankings-owned, migration 0008). Plain nullable pointer; ownership
    # is set_display_honor's service rule — see the module docstring.
    display_honor_id: Mapped[UUID | None] = mapped_column(ForeignKey("honors.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()"), onupdate=func.now()
    )


class StudentWhitelist(Base):
    """Pre-imported undergraduate student numbers (spec §5.1).

    Whitelisting a number never creates a User, and disabling an entry never
    touches an existing account; both are service-level rules.
    """

    __tablename__ = "student_whitelist"

    id: Mapped[UUID] = mapped_column(
        server_default=text("gen_random_uuid()"), primary_key=True
    )
    student_number: Mapped[str] = mapped_column(String(64), unique=True)
    # "metadata" is reserved by Declarative; the column keeps the spec name.
    meta: Mapped[dict[str, Any] | None] = mapped_column("metadata", JSONB)
    enabled: Mapped[bool] = mapped_column(server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    disabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class UserSession(Base):
    """Server-side refresh session; one row per issued refresh token (§5.6)."""

    __tablename__ = "user_sessions"

    id: Mapped[UUID] = mapped_column(
        server_default=text("gen_random_uuid()"), primary_key=True
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    refresh_token_hash: Mapped[str] = mapped_column(String(128), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Session that superseded this one at rotation time; NOT NULL on a
    # presented token means the token was already rotated (reuse signal).
    replaced_by: Mapped[UUID | None] = mapped_column(ForeignKey("user_sessions.id"))
    # When THIS row was retired by rotation (set together with
    # replaced_by). Drives the refresh replay grace window: a retired
    # token presented within REFRESH_GRACE_SECONDS resumes the chain
    # tip instead of failing — the OAuth rotation BCP for non-browser
    # clients. NULL on legacy rows = outside any window (fail closed).
    replaced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Stable-successor replay envelope: the successor generation's
    # refresh secret, Fernet-encrypted with a "replay:v1:" domain
    # prefix, written on the RETIRING row inside the same rotation
    # transaction. Within the grace window, a replay of the retired
    # token decrypts the envelope chain and re-issues the SAME live
    # generation — concurrent callers converge instead of rotating
    # (and mutually invalidating) again. The envelope dies with the
    # window (reads refuse stale rows) and can never resurrect a
    # logout-revoked lineage (successor liveness is checked on read).
    replay_envelope: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class StaffInvitation(Base):
    """One-shot, short-lived staff invitation (spec §5.8)."""

    __tablename__ = "staff_invitations"
    __table_args__ = (
        CheckConstraint(
            "role IN ('TEACHER', 'ADMIN')",
            name="role",
        ),
    )

    id: Mapped[UUID] = mapped_column(
        server_default=text("gen_random_uuid()"), primary_key=True
    )
    email_normalized: Mapped[str] = mapped_column(String(320), index=True)
    role: Mapped[str] = mapped_column(String(16))
    token_hash: Mapped[str] = mapped_column(String(128), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # §4.2: set by the admin revoke action; NULL on a fresh row and
    # cleared again by resend (a revoked invitation can come back to
    # life with a new token). The accept path rejects revoked rows.
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class TotpCredential(Base):
    """Encrypted TOTP secret for staff 2FA (spec §5.6, §5.8; TOTP 2FA
    disabled by the 2026-12-18 amendment — legacy rows retained).

    The primary key on `user_id` also enforces one credential per user.
    `confirmed_at IS NULL` marks a started-but-unconfirmed setup.
    """

    __tablename__ = "totp_credentials"

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    secret_encrypted: Mapped[bytes] = mapped_column(LargeBinary)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class RecoveryCode(Base):
    """Hashed one-use recovery code, shown once when 2FA is enabled (§5.8)."""

    __tablename__ = "recovery_codes"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "code_hash", name="uq_recovery_codes_user_id_code_hash"
        ),
    )

    id: Mapped[UUID] = mapped_column(
        server_default=text("gen_random_uuid()"), primary_key=True
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    code_hash: Mapped[str] = mapped_column(String(128))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LoginEmailChallenge(Base):
    """Hashed 6-digit staff login code, emailed on request (V1.1 §2.1).

    Deliberately its own table, not a shape of the Redis-backed phone
    OTP challenge: the email-code lifecycle is keyed by the normalized
    email (one live challenge per mailbox — verify loads the newest
    row), verified against the shared keyed digest
    (``hmac_challenge_code``, the SMS OTP's own primitive — a database
    dump must not be brute-forceable over the 10^6 code space), and
    capped at 5 verify attempts by the ``attempts`` counter. Only the
    digest rests here; the plaintext code exists in the send call and
    the recipient's mailbox only.
    """

    __tablename__ = "login_email_challenges"

    id: Mapped[UUID] = mapped_column(
        server_default=text("gen_random_uuid()"), primary_key=True
    )
    email_normalized: Mapped[str] = mapped_column(String(320), index=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class RememberedDevice(Base):
    """A 30-day remembered-login device cookie (V1.1 §2.2).

    The cookie VALUE is ``secrets.token_urlsafe(32)`` and travels only
    in the response; this row stores its SHA-256 digest, so a database
    leak cannot be replayed into a login. Independent of refresh
    tokens: revoking sessions (kick, password change) deletes these
    rows too — the device credential must not outlive the account's
    other credentials.
    """

    __tablename__ = "remembered_devices"

    id: Mapped[UUID] = mapped_column(
        server_default=text("gen_random_uuid()"), primary_key=True
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )


class LoginMobileChallenge(Base):
    """Hashed 6-digit student login code, SMSed on request (V1.1 §3).

    The exact mirror of LoginEmailChallenge — keyed digest
    (hmac_challenge_code), one live row per phone (verify loads the
    newest), 5-attempt cap — with the mailbox swapped for the E.164
    phone.
    """

    __tablename__ = "login_mobile_challenges"

    id: Mapped[UUID] = mapped_column(
        server_default=text("gen_random_uuid()"), primary_key=True
    )
    phone_e164: Mapped[str] = mapped_column(String(32), index=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
