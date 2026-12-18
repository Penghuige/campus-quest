# backend/app/modules/identity/service.py
"""Identity use cases (spec §5; backend-engineering §4-7).

``IdentityService.register_student`` owns the registration transaction:
validation, phone-uniqueness pre-check, and the User
insert all run inside one transaction whose final authority is the
database constraints — spec §5.4 并发注册最终必须由数据库约束兜底. The
pre-checks exist to produce friendly errors on the sequential path; the
unique indexes adjudicate every race that slips between check and insert
(backend-engineering §6-7). A phone token whose recorded purpose is not
REGISTER raises `otp.InvalidTokenError` (purpose confusion, spec §33.2) —
the router maps it to `OTP_TOKEN_INVALID`.
"""

from __future__ import annotations

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.error_codes import ErrorCode
from app.core.errors import BusinessError
from app.core.security import validate_password_length
from app.modules.identity.enums import Role, UserStatus
from app.modules.identity.models import User
from app.modules.identity.otp import InvalidTokenError, OtpPurpose
from app.modules.identity.ports import PasswordHasher, PhoneVerificationPort
from app.modules.identity.repository import UserRepository
from app.modules.identity.schemas import RegisterStudent
from app.modules.identity.validation import normalize_nickname, validate_student_number

_USERNAME_UNIQUE_CONSTRAINT = "uq_users_username"
_PHONE_UNIQUE_CONSTRAINT = "uq_users_phone_e164"

_VALIDATION_MESSAGE = "注册信息校验失败"
_PHONE_ALREADY_BOUND_MESSAGE = "该手机号已绑定其他账号"
_USERNAME_ALREADY_EXISTS_MESSAGE = "该学号已注册，请直接登录"


class IdentityService:
    """Registration and account lifecycle use cases (spec §5)."""

    def __init__(
        self,
        *,
        password_hasher: PasswordHasher,
        phone_verification: PhoneVerificationPort,
    ) -> None:
        # Ports are constructor-injected so the real hashing and OTP
        # implementations plug in without touching this transaction; tests
        # inject deterministic fakes through the same seams.
        self._hash_password = password_hasher
        self._phone_verification = phone_verification
        self._users = UserRepository()

    async def register_student(
        self, session: AsyncSession, command: RegisterStudent
    ) -> User:
        """Register one student atomically (open enrollment, V1.1 spec
        2026-10-16 §1 — the whitelist era ended).

        Ordering is load-bearing: pure validation runs before the phone
        token is resolved, so a malformed request never burns a single-use
        token (spec §33.2). The phone gets its friendly
        uniqueness check, and the insert flushes inside the transaction so
        ``uq_users_username`` / ``uq_users_phone_e164`` decide any race.

        The account lands in ACTIVE (owner decision 2026-12-18: registration
        approval is disabled — new students can use the product
        immediately; migration 0049 activates existing PENDING_APPROVAL
        rows, and the legacy approval machinery remains for compatibility).
        """
        student_number = self._validated_student_number(command.student_number)
        # Blank nickname defaults to the student number; a supplied one
        # is validated exactly as before (spec 2026-10-16 §1).
        nickname = (
            student_number
            if command.nickname is None or command.nickname.strip() == ""
            else self._validated_nickname(command.nickname)
        )
        # Optional password: blank = no password channel (password_hash
        # NULL — the mobile code is then the only login door).
        password = command.password
        if password is not None and password != "":
            self._require_usable_password(password)

        verified_phone = await self._phone_verification.verify_phone_token(
            command.phone_token
        )
        if verified_phone.purpose != OtpPurpose.REGISTER:
            # A proof minted for phone change or password reset must never
            # authorize account creation (spec §33.2 single-purpose proofs);
            # the typed error is the router's OTP_TOKEN_INVALID.
            raise InvalidTokenError

        if await self._users.find_by_phone_e164(session, verified_phone.phone_e164):
            raise BusinessError(
                ErrorCode.PHONE_ALREADY_BOUND,
                _PHONE_ALREADY_BOUND_MESSAGE,
                status_code=409,
            )

        user = User(
            username=student_number,
            password_hash=(
                self._hash_password(password)
                if password is not None and password != ""
                else None
            ),
            nickname=nickname,
            phone_e164=verified_phone.phone_e164,
            role=Role.STUDENT,
            status=UserStatus.ACTIVE,
        )
        session.add(user)
        try:
            await session.flush()
        except IntegrityError as exc:
            # Only the two expected unique violations become business
            # conflicts; anything else is an unknown database failure and
            # must surface as itself (backend-engineering §7).
            await session.rollback()
            violation = str(exc.orig) if exc.orig is not None else str(exc)
            if _USERNAME_UNIQUE_CONSTRAINT in violation:
                raise BusinessError(
                    ErrorCode.USERNAME_ALREADY_EXISTS,
                    _USERNAME_ALREADY_EXISTS_MESSAGE,
                    status_code=409,
                ) from exc
            if _PHONE_UNIQUE_CONSTRAINT in violation:
                raise BusinessError(
                    ErrorCode.PHONE_ALREADY_BOUND,
                    _PHONE_ALREADY_BOUND_MESSAGE,
                    status_code=409,
                ) from exc
            raise
        await session.commit()
        return user

    @staticmethod
    def _validated_student_number(value: str) -> str:
        try:
            return validate_student_number(value)
        except ValueError as exc:
            raise BusinessError(
                ErrorCode.VALIDATION_ERROR,
                _VALIDATION_MESSAGE,
                status_code=400,
                details={"field": "student_number", "reason": str(exc)},
            ) from exc

    @staticmethod
    def _validated_nickname(value: str) -> str:
        try:
            return normalize_nickname(value)
        except ValueError as exc:
            raise BusinessError(
                ErrorCode.VALIDATION_ERROR,
                _VALIDATION_MESSAGE,
                status_code=400,
                details={"field": "nickname", "reason": str(exc)},
            ) from exc

    @staticmethod
    def _require_usable_password(password: str) -> None:
        """Enforce the §5.6 password band before anything is hashed.

        The 10-128 band (no composition rules) is defined once in
        `app.core.security` — the same constants `hash_password` enforces —
        so registration reports a friendly ``VALIDATION_ERROR`` instead of
        the hasher's ``ValueError`` escaping as a 500. The band check here
        runs before the phone token is resolved, so a malformed request
        never burns a single-use token.
        """
        try:
            validate_password_length(password)
        except ValueError as exc:
            raise BusinessError(
                ErrorCode.VALIDATION_ERROR,
                _VALIDATION_MESSAGE,
                status_code=400,
                details={"field": "password", "reason": str(exc)},
            ) from exc
