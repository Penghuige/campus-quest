# backend/app/modules/identity/schemas.py
"""Identity command and response schemas (spec §5, §40).

Three deliberately different shapes (backend-engineering §9):

- ``RegisterStudent`` is an internal command dataclass, not a Pydantic
  request model: the HTTP request schema (untrusted transport input) lives
  alongside it below and constructs this command after its own parsing.
- The ``*Request`` models are the untrusted transport input of the identity
  API: plain Pydantic models carrying raw caller strings only —
  normalization and business validation belong to the services.
- The ``*Response``/public models are the response contract. Each
  enumerates its fields and is built explicitly from the ORM object —
  never serialized from it — so ``password_hash`` and any future internal
  column are unrepresentable in a response, privacy by construction
  (spec §40).
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_serializer, model_validator

from app.modules.identity.enums import Role, UserStatus
from app.modules.identity.models import User


@dataclass(frozen=True, slots=True)
class RegisterStudent:
    """Command for ``IdentityService.register_student`` (spec §5.1-5.4).

    ``student_number`` and ``nickname`` are raw caller input; the service
    validates/normalizes them through `app.modules.identity.validation`
    before any persistence. ``phone_token`` references an already-verified
    phone challenge (the OTP service owns the lifecycle). ``password`` is
    plaintext in memory only and is hashed through the ``PasswordHasher``
    port before the User row exists.
    """

    student_number: str
    phone_token: str
    nickname: str | None = None
    password: str | None = None


# --- Transport request models (raw caller input, validated by services)


class PhoneChallengeRequest(BaseModel):
    """Request one registration OTP for ``phone`` (spec §5.4, §33.2)."""

    phone: str


class PhoneChallengeVerifyRequest(BaseModel):
    """Submit the SMS code for one challenge (spec §5.4)."""

    code: str


class RegisterRequest(BaseModel):
    """Register one student (spec §5.1-5.4); registration lands ACTIVE
    per the 2026-12-18 auth-simplification amendment."""

    student_number: str
    phone_token: str
    nickname: str | None = None
    password: str | None = None


class LoginRequest(BaseModel):
    """The /auth/login body — the unified identifier form only
    (2026-10-19 spec §3.2; PR-3 retired the legacy {username} shape):
    {identifier, password, remember_device?} with the identifier a
    phone / email / student number."""

    model_config = ConfigDict(extra="forbid")

    identifier: str
    password: str
    remember_device: bool = False


class UnifiedChallengeRequest(BaseModel):
    """Ask for one login code by identifier (spec §3.1) — always 202
    from the routed service; a student number is a format-layer 422."""

    model_config = ConfigDict(extra="forbid")

    identifier: str


class UnifiedChallengeVerifyRequest(BaseModel):
    """Trade the code for the discriminated-union answer (spec §3.1).

    ``identifier``+``code`` is the code leg; BOTH omitted is the
    remembered-cookie single-factor leg (the empty-body verify).
    ``target`` rides only the empty-body leg: the slot handle from the
    probe's ``remembered[]`` entry names WHICH remembered account to
    open — omitted (or blank) takes the most recent slot, the same
    face the banner lists first."""

    model_config = ConfigDict(extra="forbid")

    identifier: str | None = None
    code: str | None = None
    remember_device: bool = False
    target: str | None = None

    @model_validator(mode="after")
    def _pair_or_neither(self) -> UnifiedChallengeVerifyRequest:
        has_id = self.identifier is not None and self.identifier.strip() != ""
        has_code = self.code is not None and self.code.strip() != ""
        if has_id != has_code:
            raise ValueError("identifier and code come as a pair, or neither")
        return self


class UnifiedChallengeTotpRequest(BaseModel):
    """Legacy ADMIN second factor completion (spec §3.1; TOTP 2FA is
    disabled, owner decision 2026-12-18, so this is dormant). The field
    is ``totp_code`` — the spec's own name; the legacy family's ``code``
    spelling retires with PR-3."""

    model_config = ConfigDict(extra="forbid")

    pending_token: str
    totp_code: str
    remember_device: bool = False


class UnifiedAuthOutcome(BaseModel):
    """The verify/login discriminated answer: ``status`` is the only
    judgment member (the frontend contract); the payloads ride their
    named optional fields. ``totp_required`` remains in the union for
    backward compatibility but is no longer emitted (TOTP 2FA is
    disabled, owner decision 2026-12-18).

    ``device_slot`` rides ONLY a response that minted a remembered
    credential this request (``remember_device`` honored) — and it is
    OMITTED, not null, when it does not: the card keeps its previous
    slot (a re-login without the checkbox must not break an older
    still-live slot's matching)."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["authenticated", "totp_required", "unregistered"]
    role: Role | None = None
    tokens: TokenPairResponse | None = None
    pending_token: str | None = None
    register_token: str | None = None
    device_slot: str | None = None

    @model_serializer(mode="wrap")
    def _omit_unset_slot(
        self, handler: Callable[[Any], dict[str, Any]]
    ) -> dict[str, Any]:
        data: dict[str, Any] = handler(self)
        if data.get("device_slot") is None:
            data.pop("device_slot", None)
        return data


class RefreshRequest(BaseModel):
    """Rotate one refresh session; the token may also arrive by cookie.

    ``refresh_token`` is omitted by cookie-authenticated clients (the
    HttpOnly refresh cookie carries it); non-browser clients pass it here.
    """

    refresh_token: str | None = None


class LogoutRequest(BaseModel):
    """Logout one session; cookie-carried tokens need no body."""

    refresh_token: str | None = None


class NicknameUpdateRequest(BaseModel):
    """Change the account nickname (spec §5.3)."""

    nickname: str


class PhoneChangeRequest(BaseModel):
    """Start a phone change: re-auth plus the NEW phone (spec §5.4)."""

    password: str
    new_phone: str


class PhoneChangeConfirmRequest(BaseModel):
    """Confirm a phone change with the NEW phone's OTP code (spec §5.4)."""

    challenge_id: UUID
    code: str


class PhoneBindRequest(BaseModel):
    """Staff first-bind (V1.1 login iteration item 1): the phone the
    ACTIVE staff account is adopting. Students use the change flow."""

    phone: str


class PhoneBindConfirmRequest(BaseModel):
    """Confirm a staff phone bind with the phone's OTP code."""

    challenge_id: UUID
    code: str


class EmailBindRequest(BaseModel):
    """Bind (or re-bind) an email and send its verification token (§5.5)."""

    email: str


class EmailVerifyRequest(BaseModel):
    """Confirm an email binding with the token from the message (§5.5)."""

    token: str


class EmailUnbindRequest(BaseModel):
    """Unbind the email after re-authentication (spec §5.5)."""

    password: str


class PasswordChangeRequest(BaseModel):
    """Rotate the password after re-authentication (spec §5.6)."""

    current_password: str
    new_password: str


class PasswordForgotRequest(BaseModel):
    """Request a password-reset OTP on the bound phone (spec §5.6)."""

    username: str


class AdminPasswordResetLinkResponse(BaseModel):
    """The one-time reset link, shown exactly once (Wave 2a §3.2)."""

    reset_token: str


class AdminBatchRequest(BaseModel):
    """The §3.5 batch: one action, up to 100 ids."""

    action: Literal["suspend", "reactivate"]
    user_ids: list[UUID] = Field(max_length=100)


class AdminBatchRowResult(BaseModel):
    """One row's outcome; ``reason`` is a stable error code string."""

    user_id: str
    ok: bool
    reason: str | None = None


class AdminBatchResponse(BaseModel):
    results: list[AdminBatchRowResult]


class AdminRoleChangeRequest(BaseModel):
    """The §3.4 TEACHER<->ADMIN flip request."""

    role: Role


class PasswordResetTokenSpendRequest(BaseModel):
    """Spend the admin-issued reset link: the token IS the
    authorization (the endpoint is public)."""

    reset_token: str
    new_password: str


class PasswordResetRequest(BaseModel):
    """Confirm a password reset with the OTP code and a new password."""

    challenge_id: UUID
    code: str
    new_password: str


class StaffInvitationAcceptRequest(BaseModel):
    """Trade the single-use invitation token for a staff account (§5.8).

    ``password`` is OPTIONAL for TEACHER (V1.1 §2.3: blank = an
    email-code-only account) and effectively mandatory for ADMIN (the
    service rejects a blank one after the invitation lookup).
    """

    token: str
    password: str | None = None


class StaffSessionResponse(BaseModel):
    """A staff session plus the legacy onboarding branch flag (V1.1 §2.3).

    ``totp_required`` is always False now (TOTP 2FA is disabled, owner
    decision 2026-12-18) — kept so older clients keep parsing the
    response; every accepted invitation is a complete login.
    """

    access_token: str
    csrf_token: str
    totp_required: bool


class StaffInvitationCreateRequest(BaseModel):
    """Issue one staff invitation (§5.8; Plan 08 T9's Admin surface).

    Raw caller input: the email's normalization and the role's
    TEACHER/ADMIN narrowing belong to ``StaffService
    .create_staff_invitation``.
    """

    model_config = ConfigDict(extra="forbid")

    email: str
    role: Role


class TotpConfirmRequest(BaseModel):
    """Confirm the pending TOTP credential with one valid code (§5.8)."""

    code: str


# --- Response models (public contract; explicit field enumeration only)


class UserPublic(BaseModel):
    """Public account view returned to the account owner (spec §40).

    The owner sees their own username/student number; no other surface
    exposes it. Status is included because ACTIVE (vs PENDING_PHONE)
    is the registration outcome clients branch on.
    """

    id: UUID
    username: str
    nickname: str
    role: Role
    status: UserStatus
    #: Whether the account holds a stored avatar (spec amendment D4).
    #: A boolean, never the object key: the display path is the
    #: ``/users/{id}/avatar`` byte proxy, and the key itself is
    #: storage plumbing that must not surface in any DTO.
    has_avatar: bool

    @classmethod
    def from_user(cls, user: User) -> UserPublic:
        """Project an ORM ``User`` into the public contract, field by field."""

        return cls(
            id=user.id,
            username=user.username,
            nickname=user.nickname,
            role=Role(user.role),
            status=UserStatus(user.status),
            has_avatar=user.avatar_object_key is not None,
        )


class RememberedDevicePublic(BaseModel):
    """One remembered device of the caller (V1.1 §2.2 self-service).

    Explicitly enumerated fields: the stored token hash is unrepresentable.
    """

    id: UUID
    created_at: datetime
    last_used_at: datetime | None
    expires_at: datetime


class OwnDevicesRevokedResponse(BaseModel):
    """DELETE /me/devices result: how many credentials were dropped."""

    revoked: int


class MePublic(UserPublic):
    """The owner's own account page (spec §40): contacts included.

    Phone and email are the owner's own data (they typed them); the DTO
    still enumerates fields explicitly, so the Argon2id verifier and any
    other internal column stay unrepresentable.
    """

    phone_e164: str | None
    email_normalized: str | None
    email_verified_at: datetime | None
    #: When the account was created (spec §40 owner's own data; the
    #: teacher info page renders it as the registration date, #17).
    #: ISO-8601 UTC via the JSON encoder — read-only, owner-only.
    created_at: datetime

    @classmethod
    def from_user(cls, user: User) -> MePublic:
        return cls(
            id=user.id,
            username=user.username,
            nickname=user.nickname,
            role=Role(user.role),
            status=UserStatus(user.status),
            has_avatar=user.avatar_object_key is not None,
            phone_e164=user.phone_e164,
            email_normalized=user.email_normalized,
            email_verified_at=user.email_verified_at,
            created_at=user.created_at,
        )


class ChallengeResponse(BaseModel):
    """Request-side view of an OTP challenge (never the code, §33.2)."""

    challenge_id: UUID
    expires_at: datetime


class PhoneTokenResponse(BaseModel):
    """The single-use proof minted by a verified challenge (spec §5.4)."""

    phone_token: str
    expires_at: datetime


class TokenPairResponse(BaseModel):
    """One issued session (spec §5.6) — cookie-only refresh delivery.

    The long-lived refresh token NEVER rides in the body:
    it travels exclusively in the HttpOnly refresh cookie the response
    sets, so a JSON body (loggers, proxies, XSS-readable storage) can
    never leak a live refresh credential. The body's ``access_token`` is
    the short-lived JWT.
    ``csrf_token`` mirrors the non-HttpOnly CSRF cookie so scripted
    clients can echo it without parsing ``Set-Cookie``.
    """

    access_token: str
    csrf_token: str
    token_type: str = "bearer"


class RegisterResponse(BaseModel):
    """Registration ends logged in (V1.1 login iteration item 4): the
    account view beside the freshly minted session — the same body the
    login path answers, so the client lands directly in the frozen-home
    browsing mode instead of bouncing through a second login (and the
    60s SMS cooldown) right after proving the phone."""

    user: UserPublic
    tokens: TokenPairResponse


class TotpSetupResponse(BaseModel):
    """A freshly generated TOTP credential, displayed exactly once (§5.8)."""

    secret: str
    otpauth_uri: str


class TotpConfirmResponse(BaseModel):
    """Recovery codes from enabling 2FA, shown exactly once (spec §5.8)."""

    recovery_codes: list[str] = Field(min_length=1)


class EmailChallengeResponse(BaseModel):
    """Request-side view of one email-verification cycle (token-less)."""

    expires_at: datetime


class MobileCodeRegisterRequest(BaseModel):
    """Trade the entry proof (a code-checked, accountless phone's
    5-minute single-use token) for an ACTIVE student account (registration
    approval disabled by the 2026-12-18 auth-simplification amendment)."""

    register_token: str
    student_number: str
    nickname: str | None = None
    password: str | None = None
