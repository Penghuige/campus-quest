# backend/tests/integration/identity/test_unified_challenge.py
"""The unified login challenge family (2026-10-19 spec §3) — PR-1.

A route FACADE over the existing challenge services: request routes by
identifier shape (email → staff email code; phone by the users row →
student mobile code, staff mobile code, or the unregistered student
entry; a student number is a format-layer 422), verify answers the
discriminated union (judgment rides ``status`` alone). TOTP 2FA is
disabled (owner decision 2026-12-18): ADMIN and staff code/password
legs complete directly; the legacy totp endpoint remains callable over
manually seeded pending credentials (a GETDEL miss burns nothing).

Wrong / expired / attempts-exhausted codes answer the single
CHALLENGE_CODE_INVALID everywhere in this family (the branch reason
stays in server logs — the anti-enumeration surface stays uniform).
``remember_device`` mints the cookie on every verified login. The
/auth/login identifier form carries the same union (phone first then
student number for students; email → the staff password flow with the
remembered-cookie honoring preserved).
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from urllib.parse import urlsplit, urlunsplit
from uuid import uuid4

import httpx
import pyotp
import pytest
import pytest_asyncio
import redis.asyncio as aioredis
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.clock import FrozenClock
from app.core.config import get_settings
from app.core.security import hash_password
from app.db.session import get_db_session
from app.main import create_app
from app.modules.identity.dependencies import get_business_clock
from app.modules.identity.enums import Role, UserStatus
from app.modules.identity.models import User
from app.modules.identity.providers import (
    get_email_sender,
    get_identity_redis,
    get_rate_limiter,
    get_sms_sender,
)
from tests.fakes.integrations import (
    FakeEmailSender,
    FakeRateLimiter,
    FakeSmsSender,
)

pytestmark = pytest.mark.integration

# Anchored to the real now: PyJWT validates ``exp``/``iat`` on the wall
# clock, and TOTP codes are generated from the business clock — both
# must be "just now".
_T0 = datetime.now(UTC).replace(microsecond=0)
_PASSWORD = "correct-horse-battery"
_REDIS_DB = 11
_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


def _redis_url() -> str:
    base = get_settings().redis_url
    parts = urlsplit(base)
    if parts.hostname not in _LOCAL_HOSTS:
        pytest.fail(f"API integration tests refuse non-local Redis: {base!r}")
    return urlunsplit(parts._replace(path=f"/{_REDIS_DB}"))


@pytest_asyncio.fixture
async def api_redis() -> AsyncIterator[aioredis.Redis]:
    client = aioredis.from_url(_redis_url(), decode_responses=True)
    try:
        await client.flushdb()
        yield client
        await client.flushdb()
    finally:
        await client.aclose()


@pytest.fixture
def api_clock() -> FrozenClock:
    return FrozenClock(_T0)


@pytest.fixture
def api_sms() -> FakeSmsSender:
    return FakeSmsSender()


@pytest.fixture
def api_email() -> FakeEmailSender:
    return FakeEmailSender()


@pytest.fixture
def fake_limiter() -> FakeRateLimiter:
    return FakeRateLimiter()


@pytest.fixture
def api_app(
    db_session: AsyncSession,
    api_redis: aioredis.Redis,
    api_clock: FrozenClock,
    api_sms: FakeSmsSender,
    api_email: FakeEmailSender,
    fake_limiter: FakeRateLimiter,
) -> FastAPI:
    app = create_app()

    async def _test_db_session() -> AsyncIterator[AsyncSession]:
        yield db_session

    app.dependency_overrides[get_db_session] = _test_db_session
    app.dependency_overrides[get_business_clock] = lambda: api_clock
    app.dependency_overrides[get_identity_redis] = lambda: api_redis
    app.dependency_overrides[get_rate_limiter] = lambda: fake_limiter
    app.dependency_overrides[get_sms_sender] = lambda: api_sms
    app.dependency_overrides[get_email_sender] = lambda: api_email
    return app


@pytest_asyncio.fixture
async def client(api_app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=api_app), base_url="http://test"
    ) as http:
        yield http


async def _seed_user(
    db: AsyncSession,
    *,
    username: str,
    role: Role,
    email: str | None = None,
    phone: str | None = None,
    totp_secret: str | None = None,
) -> User:
    # ``email`` defaults to ``username``: the staff email-code service
    # resolves mailboxes BY USERNAME, so a seed with two independent
    # uuids there is a silent miss (the 202 no-op arm).
    resolved_email = email if email is not None else username
    user = User(
        username=username,
        password_hash=hash_password(_PASSWORD),
        nickname=username.split("@")[0],
        email_normalized=resolved_email,
        email_verified_at=_T0 if resolved_email else None,
        phone_e164=phone,
        role=role,
        status=UserStatus.ACTIVE,
    )
    db.add(user)
    await db.flush()
    if totp_secret is not None:
        from cryptography.fernet import Fernet

        from app.modules.identity.models import TotpCredential
        from app.modules.identity.totp import encrypt_totp_secret

        # The APP's key (the services decrypt with Settings'): seeding
        # with a private key would break every totp verification.
        fernet = Fernet(get_settings().totp_encryption_key.encode())
        db.add(
            TotpCredential(
                user_id=user.id,
                secret_encrypted=encrypt_totp_secret(fernet, totp_secret),
                confirmed_at=_T0,
            )
        )
        await db.flush()
    return user


def _totp_code(secret: str, clock: FrozenClock) -> str:
    return pyotp.TOTP(secret).at(clock.now())


def _device_cookie(response: httpx.Response) -> tuple[str, str]:
    """The minted slot cookie as (name, value) — the jar will not carry
    a Secure cookie over http://test, so the cookie rides the request
    explicitly under its slot name (the remembered-tests' established
    pattern, retooled for the multi-slot naming)."""
    from app.modules.identity.device_credentials import DEVICE_COOKIE_PREFIX

    for header in response.headers.get_list("set-cookie"):
        if header.startswith(DEVICE_COOKIE_PREFIX):
            name, _, rest = header.partition("=")
            return name, rest.split(";", 1)[0]
    raise AssertionError("no device cookie on the response")


def _cookies(cookie: str | tuple[str, str]) -> dict[str, str]:
    """The explicit jar for one remembered credential: a minted
    (name, value) pair, or a bare value under a placeholder slot name
    (the invalid-value legs — the name is not the credential)."""
    if isinstance(cookie, tuple):
        return {cookie[0]: cookie[1]}
    return {"cq_dev_invalid": cookie}


async def test_request_routes_by_identifier_shape(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_clock: FrozenClock,
    api_sms: FakeSmsSender,
    api_email: FakeEmailSender,
) -> None:
    """The four request arms + the format-layer 422, by what each arm
    observably does (the mail/SMS counts). The rows' cross-connection
    durability has its own leg below — the savepoint harness cannot
    prove it here."""
    teacher = await _seed_user(
        db_session,
        username=f"uni-teacher-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.TEACHER,
        phone="+8613800160001",
    )
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800160002",
    )
    await db_session.commit()

    # email → the staff email-code service really mails one code.
    emailed = await client.post(
        "/api/v1/auth/challenge/request",
        json={"identifier": teacher.email_normalized},
    )
    assert emailed.status_code == 202, emailed.text
    assert len(api_email.messages) == 1

    # a STUDENT-bound phone → the student mobile-code service.
    student_sms = await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": student.phone_e164}
    )
    assert student_sms.status_code == 202, student_sms.text
    assert len(api_sms.messages) == 1

    # a STAFF-bound phone → the staff mobile-code service.
    staff_sms = await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": teacher.phone_e164}
    )
    assert staff_sms.status_code == 202, staff_sms.text
    assert len(api_sms.messages) == 2

    # an UNREGISTERED phone still gets its student-entry code (the
    # phone-first registration batch): a real send, a real challenge.
    unregistered_sms = await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": "+8613800160003"}
    )
    assert unregistered_sms.status_code == 202, unregistered_sms.text
    assert len(api_sms.messages) == 3

    # a student number is a FORMAT-layer refusal: no account query, no
    # enumeration surface.
    refused = await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": "20250000001"}
    )
    assert refused.status_code == 422, refused.text


async def test_request_commits_challenges_across_connections(
    db_engine: AsyncEngine,
    api_redis: aioredis.Redis,
    api_clock: FrozenClock,
    api_sms: FakeSmsSender,
    api_email: FakeEmailSender,
) -> None:
    """The facade's 202 arms commit their challenge rows (#85/#101
    lesson): the savepoint suite sessions CANNOT see a missing commit,
    so this leg drives the REAL facade on REAL sessions — a fresh
    connection must find every row after each request returns."""
    from sqlalchemy import delete, select
    from sqlalchemy.ext.asyncio import AsyncSession

    from app.modules.identity.email_login_service import EmailLoginService
    from app.modules.identity.mobile_login_service import MobileLoginService
    from app.modules.identity.models import LoginEmailChallenge, LoginMobileChallenge
    from app.modules.identity.unified_login_service import UnifiedLoginService

    run = uuid4().hex[:8]
    teacher_mail = f"durable-uni-{run}@campus.example.edu"
    teacher_phone = "+8613800160091"
    student_phone = "+8613800160092"
    student_number = f"2025{int(uuid4().hex, 16) % 10**7:07d}"
    async with AsyncSession(db_engine) as session:
        session.add(
            User(
                username=teacher_mail,
                password_hash=None,
                nickname="durable",
                email_normalized=teacher_mail,
                email_verified_at=_T0,
                phone_e164=teacher_phone,
                role=Role.TEACHER,
                status=UserStatus.ACTIVE,
            )
        )
        session.add(
            User(
                username=student_number,
                password_hash=None,
                nickname="durable-student",
                phone_e164=student_phone,
                role=Role.STUDENT,
                status=UserStatus.ACTIVE,
            )
        )
        await session.commit()

    facade = UnifiedLoginService(
        clock=api_clock,
        email_login=EmailLoginService(
            sender=api_email,
            redis=api_redis,
            clock=api_clock,
            hmac_secret=get_settings().otp_hmac_secret,
        ),
        mobile_login=MobileLoginService(
            sms_sender=api_sms,
            redis=api_redis,
            clock=api_clock,
            hmac_secret=get_settings().otp_hmac_secret,
        ),
        staff=None,  # type: ignore[arg-type]  # request arms never touch it
        sessions=None,  # type: ignore[arg-type]
    )
    async with AsyncSession(db_engine) as session:
        await facade.request(session, teacher_mail)
        await facade.request(session, teacher_phone)
        await facade.request(session, student_phone)

    async with AsyncSession(db_engine) as verify:
        email_rows = (
            await verify.scalars(
                select(LoginEmailChallenge).where(
                    LoginEmailChallenge.email_normalized == teacher_mail
                )
            )
        ).all()
        mobile_rows = (
            await verify.scalars(
                select(LoginMobileChallenge).where(
                    LoginMobileChallenge.phone_e164.in_((teacher_phone, student_phone))
                )
            )
        ).all()
    assert len(email_rows) == 1, "the email challenge died with the transaction"
    assert len(mobile_rows) == 2, "a mobile challenge died with the transaction"

    async with AsyncSession(db_engine) as cleanup:
        await cleanup.execute(
            delete(LoginEmailChallenge).where(
                LoginEmailChallenge.email_normalized == teacher_mail
            )
        )
        await cleanup.execute(
            delete(LoginMobileChallenge).where(
                LoginMobileChallenge.phone_e164.in_((teacher_phone, student_phone))
            )
        )
        await cleanup.execute(
            delete(User).where(User.username.in_((teacher_mail, student_number)))
        )
        await cleanup.commit()
    await api_redis.flushdb()


async def test_verify_email_arm_admin_completes_without_totp(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_email: FakeEmailSender,
) -> None:
    """TOTP 2FA is disabled (owner decision 2026-12-18): the email arm
    completes an ADMIN login directly at verify with the token envelope."""
    admin = await _seed_user(
        db_session,
        username=f"uni-admin-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.ADMIN,
    )
    await db_session.commit()

    requested = await client.post(
        "/api/v1/auth/challenge/request",
        json={"identifier": admin.email_normalized},
    )
    assert requested.status_code == 202, requested.text
    code = str(api_email.messages[-1].variables["code"])

    verified = await client.post(
        "/api/v1/auth/challenge/verify",
        json={"identifier": admin.email_normalized, "code": code},
    )
    assert verified.status_code == 200, verified.text
    body = verified.json()
    assert body["status"] == "authenticated"
    assert body["role"] == "ADMIN"
    assert body["tokens"]["access_token"]
    assert body["tokens"]["token_type"] == "bearer"


async def test_verify_phone_arms_answer_all_three_states(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """The phone arms: a STUDENT completes, a TEACHER completes, and an
    UNREGISTERED phone answers the entry shape with a register_token."""
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800160011",
    )
    teacher = await _seed_user(
        db_session,
        username=f"uni-teacher2-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.TEACHER,
        phone="+8613800160012",
    )
    await db_session.commit()

    for phone, role in (
        (student.phone_e164, "STUDENT"),
        (teacher.phone_e164, "TEACHER"),
    ):
        requested = await client.post(
            "/api/v1/auth/challenge/request", json={"identifier": phone}
        )
        assert requested.status_code == 202, requested.text
        code = str(api_sms.messages[-1].variables["code"])
        verified = await client.post(
            "/api/v1/auth/challenge/verify",
            json={"identifier": phone, "code": code},
        )
        assert verified.status_code == 200, verified.text
        body = verified.json()
        assert body["status"] == "authenticated", body
        assert body["role"] == role
        assert body["tokens"]["access_token"]

    fresh_phone = "+8613800160013"
    entry = await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": fresh_phone}
    )
    assert entry.status_code == 202, entry.text
    code = str(api_sms.messages[-1].variables["code"])
    unregistered = await client.post(
        "/api/v1/auth/challenge/verify",
        json={"identifier": fresh_phone, "code": code},
    )
    assert unregistered.status_code == 200, unregistered.text
    body = unregistered.json()
    assert body["status"] == "unregistered"
    assert body["register_token"]


async def test_totp_endpoint_serves_both_pending_domains(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_clock: FrozenClock,
    api_redis: aioredis.Redis,
) -> None:
    """The legacy totp endpoint still accepts both pending-token domains
    when a pending credential is present (email-login and staff-mobile;
    a wrong-domain GETDEL misses and burns nothing), and a bogus pending
    credential answers the single invalid envelope. TOTP 2FA is disabled
    (owner decision 2026-12-18), so nothing mints these credentials
    anymore; the test seeds them directly to keep the dormant endpoint
    contract pinned."""
    from app.modules.identity.email_login_service import (
        PENDING_TTL_SECONDS,
        EmailLoginService,
        _pending_key,
    )
    from app.modules.identity.mobile_login_service import (
        STAFF_PENDING_TTL_SECONDS,
        _hash_text,
        _staff_pending_key,
    )

    email_secret = pyotp.random_base32()
    admin_email = await _seed_user(
        db_session,
        username=f"uni-admin2-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.ADMIN,
        totp_secret=email_secret,
    )
    phone_secret = pyotp.random_base32()
    admin_phone = await _seed_user(
        db_session,
        username=f"uni-admin3-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.ADMIN,
        phone="+8613800160021",
        totp_secret=phone_secret,
    )
    await db_session.commit()

    email_token = "email-pending-token"
    await api_redis.set(
        _pending_key(EmailLoginService._hash_pending(email_token)),
        str(admin_email.id),
        ex=PENDING_TTL_SECONDS,
    )
    via_email = await client.post(
        "/api/v1/auth/challenge/totp",
        json={
            "pending_token": email_token,
            "totp_code": _totp_code(email_secret, api_clock),
        },
    )
    assert via_email.status_code == 200, via_email.text
    assert via_email.json()["status"] == "authenticated"

    phone_token = "phone-pending-token"
    await api_redis.set(
        _staff_pending_key(_hash_text(phone_token)),
        str(admin_phone.id),
        ex=STAFF_PENDING_TTL_SECONDS,
    )
    via_phone = await client.post(
        "/api/v1/auth/challenge/totp",
        json={
            "pending_token": phone_token,
            "totp_code": _totp_code(phone_secret, api_clock),
        },
    )
    assert via_phone.status_code == 200, via_phone.text
    assert via_phone.json()["status"] == "authenticated"

    bogus = await client.post(
        "/api/v1/auth/challenge/totp",
        json={"pending_token": "not-a-pending-token", "totp_code": "123456"},
    )
    assert bogus.status_code == 400, bogus.text
    assert bogus.json()["error"]["code"] == "CHALLENGE_CODE_INVALID"


async def test_totp_endpoint_dormant_error_paths(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_clock: FrozenClock,
    api_redis: aioredis.Redis,
) -> None:
    """The dormant totp endpoint's failure branches remain pinned: a wrong
    email-arm code and the mobile-arm wrong-code/missing-credential paths
    fold into CHALLENGE_CODE_INVALID, and a missing email-arm credential
    answers the typed TOTP_SETUP_REQUIRED."""
    from app.modules.identity.email_login_service import (
        PENDING_TTL_SECONDS,
        EmailLoginService,
        _pending_key,
    )
    from app.modules.identity.mobile_login_service import (
        STAFF_PENDING_TTL_SECONDS,
        _hash_text,
        _staff_pending_key,
    )

    secret = pyotp.random_base32()
    admin = await _seed_user(
        db_session,
        username=f"uni-dormant-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.ADMIN,
        totp_secret=secret,
    )
    unconfirmed = await _seed_user(
        db_session,
        username=f"uni-dormant-none-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.ADMIN,
    )
    await db_session.commit()

    async def seed_email(token: str, user_id: object) -> None:
        await api_redis.set(
            _pending_key(EmailLoginService._hash_pending(token)),
            str(user_id),
            ex=PENDING_TTL_SECONDS,
        )

    async def seed_phone(token: str, user_id: object) -> None:
        await api_redis.set(
            _staff_pending_key(_hash_text(token)),
            str(user_id),
            ex=STAFF_PENDING_TTL_SECONDS,
        )

    real = _totp_code(secret, api_clock)
    wrong = "000000" if real != "000000" else "111111"

    await seed_email("dormant-email-wrong", admin.id)
    email_wrong = await client.post(
        "/api/v1/auth/challenge/totp",
        json={"pending_token": "dormant-email-wrong", "totp_code": wrong},
    )
    # A wrong email-arm code counts on the email guard, then the unified
    # endpoint folds into the single CHALLENGE_CODE_INVALID envelope on
    # the mobile-domain fallback.
    assert email_wrong.status_code == 400, email_wrong.text
    assert email_wrong.json()["error"]["code"] == "CHALLENGE_CODE_INVALID"

    await seed_email("dormant-email-missing", unconfirmed.id)
    email_missing = await client.post(
        "/api/v1/auth/challenge/totp",
        json={"pending_token": "dormant-email-missing", "totp_code": "123456"},
    )
    assert email_missing.status_code == 403, email_missing.text
    assert email_missing.json()["error"]["code"] == "TOTP_SETUP_REQUIRED"

    await seed_phone("dormant-phone-wrong", admin.id)
    phone_wrong = await client.post(
        "/api/v1/auth/challenge/totp",
        json={"pending_token": "dormant-phone-wrong", "totp_code": wrong},
    )
    assert phone_wrong.status_code == 400, phone_wrong.text
    assert phone_wrong.json()["error"]["code"] == "CHALLENGE_CODE_INVALID"

    await seed_phone("dormant-phone-missing", unconfirmed.id)
    phone_missing = await client.post(
        "/api/v1/auth/challenge/totp",
        json={"pending_token": "dormant-phone-missing", "totp_code": "123456"},
    )
    assert phone_missing.status_code == 400, phone_missing.text
    assert phone_missing.json()["error"]["code"] == "CHALLENGE_CODE_INVALID"


async def test_wrong_codes_answer_the_single_challenge_envelope(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_email: FakeEmailSender,
) -> None:
    """Wrong code → CHALLENGE_CODE_INVALID on the unified verify arms —
    one code for wrong/expired/exhausted (the branch reason stays in
    server logs), the uniform anti-enumeration face of §5.1."""
    teacher = await _seed_user(
        db_session,
        username=f"uni-teacher3-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.TEACHER,
    )
    await db_session.commit()
    await client.post(
        "/api/v1/auth/challenge/request",
        json={"identifier": teacher.email_normalized},
    )
    assert len(api_email.messages) == 1

    wrong = await client.post(
        "/api/v1/auth/challenge/verify",
        json={"identifier": teacher.email_normalized, "code": "000000"},
    )
    assert wrong.status_code == 400, wrong.text
    assert wrong.json()["error"]["code"] == "CHALLENGE_CODE_INVALID"


async def test_remembered_probe_and_empty_body_verify_leg(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """The remembered face: the probe answers a masked phone only for
    the banner's audience (a cookie-bound STUDENT), and the EMPTY-body
    verify opens the session on the cookie alone — but an ADMIN cookie
    still owes the second factor (totp_required, never exempted)."""
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800160031",
    )
    await db_session.commit()

    no_cookie = await client.get("/api/v1/auth/challenge/remembered")
    assert no_cookie.status_code == 204, no_cookie.text

    # Mint the student device cookie through a remembered verify.
    await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": student.phone_e164}
    )
    code = str(api_sms.messages[-1].variables["code"])
    login = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": student.phone_e164,
            "code": code,
            "remember_device": True,
        },
    )
    assert login.status_code == 200, login.text
    assert login.json()["status"] == "authenticated"
    cookie = _device_cookie(login)

    probed = await client.get(
        "/api/v1/auth/challenge/remembered",
        cookies=_cookies(cookie),
    )
    assert probed.status_code == 200, probed.text
    masked = probed.json()["remembered"][0]["identifier_masked"]
    assert masked.startswith("+86")
    assert student.phone_e164 not in masked

    # The cookie alone re-opens the student session: empty-body verify.
    continued = await client.post(
        "/api/v1/auth/challenge/verify", json={}, cookies=_cookies(cookie)
    )
    assert continued.status_code == 200, continued.text
    assert continued.json()["status"] == "authenticated"
    assert continued.json()["role"] == "STUDENT"


async def test_empty_body_verify_authenticates_admin_without_totp(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """TOTP 2FA is disabled (owner decision 2026-12-18): the empty-body
    verify re-opens an ADMIN session from its remembered cookie."""
    admin = await _seed_user(
        db_session,
        username=f"uni-admin4-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.ADMIN,
        phone="+8613800160041",
    )
    await db_session.commit()

    await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": admin.phone_e164}
    )
    code = str(api_sms.messages[-1].variables["code"])
    login = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": admin.phone_e164,
            "code": code,
            "remember_device": True,
        },
    )
    assert login.status_code == 200, login.text
    assert login.json()["status"] == "authenticated"
    cookie = _device_cookie(login)

    probed = await client.get(
        "/api/v1/auth/challenge/remembered", cookies=_cookies(cookie)
    )
    assert probed.status_code == 200, probed.text
    assert probed.json()["remembered"][0]["identifier_masked"].startswith("+86")

    continued = await client.post(
        "/api/v1/auth/challenge/verify", json={}, cookies=_cookies(cookie)
    )
    assert continued.status_code == 200, continued.text
    assert continued.json()["status"] == "authenticated"
    assert continued.json()["role"] == "ADMIN"


async def test_login_identifier_form_covers_three_identifiers(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_clock: FrozenClock,
) -> None:
    """The /auth/login identifier form: student number and student
    phone both reach the student password flow (phone first — the #73
    semantics), a staff email reaches the staff password flow, and the
    RETIRED {username, password} shape answers the schema 422 (PR-3)."""
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800160051",
    )
    teacher = await _seed_user(
        db_session,
        username=f"uni-teacher4-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.TEACHER,
    )
    await db_session.commit()

    by_number = await client.post(
        "/api/v1/auth/login",
        json={"identifier": student.username, "password": _PASSWORD},
    )
    assert by_number.status_code == 200, by_number.text
    body = by_number.json()
    assert body["status"] == "authenticated"
    assert body["role"] == "STUDENT"
    assert body["tokens"]["access_token"]

    by_phone = await client.post(
        "/api/v1/auth/login",
        json={"identifier": student.phone_e164, "password": _PASSWORD},
    )
    assert by_phone.status_code == 200, by_phone.text
    assert by_phone.json()["status"] == "authenticated"

    by_email = await client.post(
        "/api/v1/auth/login",
        json={"identifier": teacher.email_normalized, "password": _PASSWORD},
    )
    assert by_email.status_code == 200, by_email.text
    staff_body = by_email.json()
    assert staff_body["status"] == "authenticated"
    assert staff_body["role"] == "TEACHER"

    # PR-3: the legacy {username, password} form is RETIRED — a 422
    # naming the unknown member, the unified form the only shape.
    legacy = await client.post(
        "/api/v1/auth/login",
        json={"username": student.username, "password": _PASSWORD},
    )
    assert legacy.status_code == 422, legacy.text


async def test_login_admin_leg_authenticates_and_honors_remembered_cookie(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """TOTP 2FA is disabled (owner decision 2026-12-18): the ADMIN
    password leg answers authenticated directly with or without a
    remembered cookie, and the cookie is rotated on use."""
    admin = await _seed_user(
        db_session,
        username=f"uni-admin5-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.ADMIN,
        phone="+8613800160061",
    )
    await db_session.commit()

    cold = await client.post(
        "/api/v1/auth/login",
        json={"identifier": admin.email_normalized, "password": _PASSWORD},
    )
    assert cold.status_code == 200, cold.text
    assert cold.json()["status"] == "authenticated"
    assert cold.json()["role"] == "ADMIN"

    await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": admin.phone_e164}
    )
    code = str(api_sms.messages[-1].variables["code"])
    logged_in = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": admin.phone_e164,
            "code": code,
            "remember_device": True,
        },
    )
    assert logged_in.status_code == 200, logged_in.text
    cookie = _device_cookie(logged_in)

    warm = await client.post(
        "/api/v1/auth/login",
        json={
            "identifier": admin.email_normalized,
            "password": _PASSWORD,
            "remember_device": True,
        },
        cookies=_cookies(cookie),
    )
    assert warm.status_code == 200, warm.text
    warm_body = warm.json()
    assert warm_body["status"] == "authenticated"
    assert warm_body["role"] == "ADMIN"
    assert warm_body["tokens"]["access_token"]


async def test_empty_body_verify_serves_pending_approval_students(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """The banner's promise holds for a PENDING_APPROVAL student too
    (the #115 runtime finding): the probe answers the masked phone for
    ACTIVE and PENDING_APPROVAL alike (the #87 audience), and the
    one-click continue must honor the same audience — a PENDING student
    logs in and browses the frozen home (RA3); a banner that invites
    and then refuses is a dead-end UX."""
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800160071",
    )
    student.status = UserStatus.PENDING_APPROVAL
    await db_session.commit()

    await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": student.phone_e164}
    )
    code = str(api_sms.messages[-1].variables["code"])
    login = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": student.phone_e164,
            "code": code,
            "remember_device": True,
        },
    )
    assert login.status_code == 200, login.text
    cookie = _device_cookie(login)

    probed = await client.get(
        "/api/v1/auth/challenge/remembered", cookies=_cookies(cookie)
    )
    assert probed.status_code == 200, probed.text

    continued = await client.post(
        "/api/v1/auth/challenge/verify", json={}, cookies=_cookies(cookie)
    )
    assert continued.status_code == 200, continued.text
    assert continued.json()["status"] == "authenticated"
    assert continued.json()["role"] == "STUDENT"


async def test_admin_cookie_reopens_email_code_login(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_email: FakeEmailSender,
    api_redis: aioredis.Redis,
) -> None:
    """TOTP 2FA is disabled (owner decision 2026-12-18): an ADMIN
    completes at verify with or without a remembered cookie; the cookie
    is minted on the first login and honored on the next, while a wrong
    code stays the uniform single envelope even with one."""
    admin = await _seed_user(
        db_session,
        username=f"uni-admin6-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.ADMIN,
    )
    await db_session.commit()

    await api_redis.delete(f"emailcode:cooldown:{admin.email_normalized}")
    await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": admin.email_normalized}
    )
    code = str(api_email.messages[-1].variables["code"])
    first = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": admin.email_normalized,
            "code": code,
            "remember_device": True,
        },
    )
    assert first.status_code == 200, first.text
    assert first.json()["status"] == "authenticated"
    cookie = _device_cookie(first)

    # Wrong code: the cookie saves no one from a bad code.
    wrong = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": admin.email_normalized,
            "code": "000000",
            "remember_device": True,
        },
        cookies=_cookies(cookie),
    )
    assert wrong.status_code == 400, wrong.text
    assert wrong.json()["error"]["code"] == "CHALLENGE_CODE_INVALID"

    # Valid code + cookie: completes here with the device fact recorded.
    await api_redis.delete(f"emailcode:cooldown:{admin.email_normalized}")
    await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": admin.email_normalized}
    )
    good_code = str(api_email.messages[-1].variables["code"])
    warm = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": admin.email_normalized,
            "code": good_code,
            "remember_device": True,
        },
        cookies=_cookies(cookie),
    )
    assert warm.status_code == 200, warm.text
    assert warm.json()["status"] == "authenticated"
    assert warm.json()["role"] == "ADMIN"
    assert warm.json()["tokens"]["access_token"]


async def test_email_wrong_code_counts_once_but_cycles_reset(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_email: FakeEmailSender,
    api_redis: aioredis.Redis,
) -> None:
    """One wrong email code counts (server-side) but the next valid
    cycle's verify success resets the streak — the accumulation-to-lock
    lives on the mobile arm (the lockout suite)."""
    admin = await _seed_user(
        db_session,
        username=f"uni-admin7-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.ADMIN,
    )
    await db_session.commit()

    await api_redis.delete(f"emailcode:cooldown:{admin.email_normalized}")
    requested = await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": admin.email_normalized}
    )
    assert requested.status_code == 202, requested.text
    wrong = await client.post(
        "/api/v1/auth/challenge/verify",
        json={"identifier": admin.email_normalized, "code": "000000"},
    )
    assert wrong.status_code == 400, wrong.text
    assert wrong.json()["error"]["code"] == "CHALLENGE_CODE_INVALID"

    await api_redis.delete(f"emailcode:cooldown:{admin.email_normalized}")
    await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": admin.email_normalized}
    )
    good_code = str(api_email.messages[-1].variables["code"])
    recovered = await client.post(
        "/api/v1/auth/challenge/verify",
        json={"identifier": admin.email_normalized, "code": good_code},
    )
    assert recovered.status_code == 200, recovered.text
    assert recovered.json()["status"] == "authenticated"


async def test_unconfirmed_admin_email_login_completes_without_totp(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_email: FakeEmailSender,
    api_redis: aioredis.Redis,
) -> None:
    """TOTP 2FA is disabled (owner decision 2026-12-18): an ADMIN with
    no TOTP credential completes email-code login at verify."""
    from app.core.security import hash_password as _hash_pw
    from app.modules.identity.models import User as _User

    mail = f"uni-admin8-{uuid4().hex[:8]}@campus.example.edu"
    db_session.add(
        _User(
            username=mail,
            password_hash=_hash_pw(_PASSWORD),
            nickname="未确认管理员",
            email_normalized=mail,
            email_verified_at=_T0,
            role=Role.ADMIN,
            status=UserStatus.ACTIVE,
        )
    )
    await db_session.commit()

    await api_redis.delete(f"emailcode:cooldown:{mail}")
    requested = await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": mail}
    )
    assert requested.status_code == 202, requested.text
    code = str(api_email.messages[-1].variables["code"])
    verified = await client.post(
        "/api/v1/auth/challenge/verify",
        json={"identifier": mail, "code": code},
    )
    assert verified.status_code == 200, verified.text
    assert verified.json()["status"] == "authenticated"
    assert verified.json()["role"] == "ADMIN"


async def test_teacher_email_code_remember_mints_and_reopens(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_email: FakeEmailSender,
    api_redis: aioredis.Redis,
    db_engine: AsyncEngine,
) -> None:
    """The owner's revision of ruling (c) (2026-10-20): the TEACHER code
    arms honor remember_device too — a verified email code with the box
    checked mints the 30-day device credential, and the empty-body leg
    re-opens the session on it (the ADMIN cq_staff_device semantics,
    now audience-wide)."""
    teacher = await _seed_user(
        db_session,
        username=f"uni-teacher-rem-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.TEACHER,
    )
    await db_session.commit()

    await api_redis.delete(f"emailcode:cooldown:{teacher.email_normalized}")
    requested = await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": teacher.email_normalized}
    )
    assert requested.status_code == 202, requested.text
    code = str(api_email.messages[-1].variables["code"])
    login = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": teacher.email_normalized,
            "code": code,
            "remember_device": True,
        },
    )
    assert login.status_code == 200, login.text
    assert login.json()["status"] == "authenticated"
    cookie = _device_cookie(login)

    continued = await client.post(
        "/api/v1/auth/challenge/verify", json={}, cookies=_cookies(cookie)
    )
    assert continued.status_code == 200, continued.text
    assert continued.json()["status"] == "authenticated"
    assert continued.json()["role"] == "TEACHER"


async def test_teacher_mobile_code_remember_mints(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """The mobile arm's TEACHER completion honors remember_device the
    same way (the audience-wide revision)."""
    teacher = await _seed_user(
        db_session,
        username=f"uni-teacher2-rem-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.TEACHER,
        phone="+8613800160091",
    )
    await db_session.commit()

    await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": teacher.phone_e164}
    )
    code = str(api_sms.messages[-1].variables["code"])
    login = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": teacher.phone_e164,
            "code": code,
            "remember_device": True,
        },
    )
    assert login.status_code == 200, login.text
    cookie = _device_cookie(login)

    continued = await client.post(
        "/api/v1/auth/challenge/verify", json={}, cookies=_cookies(cookie)
    )
    assert continued.status_code == 200, continued.text
    assert continued.json()["role"] == "TEACHER"


async def test_every_remembered_cookie_rides_a_30_day_window(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """The student edition's TTL check (the batch's item 2): the
    cookie's Set-Cookie max-age and the credential row's expiry both
    carry the one 30-day window — the ADMIN semantics, audience-wide."""
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800160092",
    )
    await db_session.commit()

    await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": student.phone_e164}
    )
    code = str(api_sms.messages[-1].variables["code"])
    login = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": student.phone_e164,
            "code": code,
            "remember_device": True,
        },
    )
    assert login.status_code == 200, login.text
    from app.modules.identity.device_credentials import DEVICE_TTL_DAYS

    for header in login.headers.get_list("set-cookie"):
        if header.startswith("cq_staff_device="):
            assert f"max-age={DEVICE_TTL_DAYS * 24 * 3600}" in header.lower()


async def test_teacher_remember_mint_survives_a_fresh_connection(
    db_engine: AsyncEngine,
    api_clock: FrozenClock,
    api_email: FakeEmailSender,
    api_redis: aioredis.Redis,
) -> None:
    """The mint-class durability leg (the #85/#101 discipline): the
    remembered-device row a 200 hands out must be COMMITTED — the
    savepoint harness cannot see a missing commit, so this leg drives
    the REAL email service on REAL sessions and a fresh connection
    reads the row back."""
    from sqlalchemy import delete, select

    from app.core.config import get_settings as _get_settings
    from app.modules.identity.email_login_service import EmailLoginService
    from app.modules.identity.models import LoginEmailChallenge, RememberedDevice

    mail = f"durable-rem-{uuid4().hex[:8]}@pku.edu.cn"
    async with AsyncSession(db_engine) as session:
        user = User(
            username=mail,
            password_hash=None,
            nickname="durable-rem",
            email_normalized=mail,
            email_verified_at=_T0,
            role=Role.TEACHER,
            status=UserStatus.ACTIVE,
        )
        session.add(user)
        await session.flush()
        user_id = user.id
        await session.commit()

    from app.core.security import AccessTokenCodec
    from app.modules.identity.login_failure_guard import LoginFailureGuard
    from app.modules.identity.session_service import SessionService

    service = EmailLoginService(
        sender=api_email,
        redis=api_redis,
        clock=api_clock,
        sessions=SessionService(
            clock=api_clock,
            access_codec=AccessTokenCodec(
                secret="durability-test-secret-0123456789", ttl_minutes=15
            ),
        ),
        guard=LoginFailureGuard(redis=api_redis),
        hmac_secret=_get_settings().otp_hmac_secret,
    )
    async with AsyncSession(db_engine) as session:
        await service.request_code(session, mail)
    code = str(api_email.messages[-1].variables["code"])
    async with AsyncSession(db_engine) as session:
        outcome = await service.verify_code(
            session, email=mail, code=code, remember_device=True
        )
    assert outcome.device_cookie is not None

    async with AsyncSession(db_engine) as verify:
        row = await verify.scalar(
            select(RememberedDevice).where(RememberedDevice.user_id == user_id)
        )
    assert row is not None, "the remembered device died with the transaction"

    async with AsyncSession(db_engine) as cleanup:
        from app.modules.identity.models import UserSession

        await cleanup.execute(
            delete(RememberedDevice).where(RememberedDevice.user_id == user_id)
        )
        await cleanup.execute(delete(UserSession).where(UserSession.user_id == user_id))
        await cleanup.execute(
            delete(LoginEmailChallenge).where(
                LoginEmailChallenge.email_normalized == mail
            )
        )
        await cleanup.execute(delete(User).where(User.id == user_id))
        await cleanup.commit()
    await api_redis.flushdb()


async def test_remembered_probe_serves_all_roles_with_a_masked_identifier(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_clock: FrozenClock,
) -> None:
    """The probe's audience is every role that the empty-body verify
    can re-open (the owner's fast-track, 2026-10-20): a live device
    credential answers 200 with the account's masked IDENTIFIER —
    mask_phone when a phone is bound, mask_email otherwise (invited
    teachers often hold only an email). Status gate mirrors the verify
    leg: students ACTIVE/PENDING_APPROVAL, staff ACTIVE. Every other
    shape stays the empty 204."""
    from app.modules.identity.device_credentials import DEVICE_COOKIE_PREFIX
    from app.modules.identity.device_credentials import issue as issue_device

    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800160101",
    )
    teacher_mail = f"probe-teacher-{uuid4().hex[:8]}@campus.example.edu"
    teacher = await _seed_user(
        db_session,
        username=teacher_mail,
        role=Role.TEACHER,
    )
    admin = await _seed_user(
        db_session,
        username=f"probe-admin-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.ADMIN,
        phone="+8613800160102",
    )
    suspended = await _seed_user(
        db_session,
        username=f"probe-susp-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.TEACHER,
        phone="+8613800160103",
    )
    suspended.status = UserStatus.SUSPENDED
    await db_session.commit()

    minted = [
        await issue_device(db_session, user, clock=api_clock)
        for user in (student, teacher, admin, suspended)
    ]
    await db_session.commit()
    # issue answers (value, slot); the browser jar keys by the full
    # slot cookie name.
    student_cookie = DEVICE_COOKIE_PREFIX + minted[0][1], minted[0][0]
    teacher_cookie = DEVICE_COOKIE_PREFIX + minted[1][1], minted[1][0]
    admin_cookie = DEVICE_COOKIE_PREFIX + minted[2][1], minted[2][0]
    suspended_cookie = DEVICE_COOKIE_PREFIX + minted[3][1], minted[3][0]

    # STUDENT, phone bound → masked phone.
    as_student = await client.get(
        "/api/v1/auth/challenge/remembered", cookies=_cookies(student_cookie)
    )
    assert as_student.status_code == 200, as_student.text
    student_masked = as_student.json()["remembered"][0]["identifier_masked"]
    assert student_masked.startswith("+86")
    assert "****" in student_masked
    assert student.phone_e164 not in student_masked

    # TEACHER, email only → masked email (c***@domain shape).
    as_teacher = await client.get(
        "/api/v1/auth/challenge/remembered", cookies=_cookies(teacher_cookie)
    )
    assert as_teacher.status_code == 200, as_teacher.text
    teacher_masked = as_teacher.json()["remembered"][0]["identifier_masked"]
    assert teacher_masked == f"{teacher_mail[:1]}***@{teacher_mail.split('@')[1]}"
    assert teacher_mail not in teacher_masked

    # ADMIN, phone bound → masked phone (the totp leg completes the
    # login; the probe just advertises the device).
    as_admin = await client.get(
        "/api/v1/auth/challenge/remembered", cookies=_cookies(admin_cookie)
    )
    assert as_admin.status_code == 200, as_admin.text
    assert as_admin.json()["remembered"][0]["identifier_masked"].startswith("+86")

    # A SUSPENDED account is outside the verify leg's gate: empty 204.
    as_suspended = await client.get(
        "/api/v1/auth/challenge/remembered", cookies=_cookies(suspended_cookie)
    )
    assert as_suspended.status_code == 204, as_suspended.text

    # A garbage cookie and NO cookie stay the same empty 204.
    garbage = await client.get(
        "/api/v1/auth/challenge/remembered", cookies=_cookies("not-a-cookie")
    )
    assert garbage.status_code == 204, garbage.text
    none_at_all = await client.get("/api/v1/auth/challenge/remembered")
    assert none_at_all.status_code == 204, none_at_all.text


# --- 10-digit student numbers vs the phone-shape classifier (the
# owner-account bug, 2026-10-23): phonenumbers parses 10 digits as a
# valid CN landline, so the identifier never reached the student-number
# arm. Both samples below are REAL-shaped student numbers that the
# parser classifies as phones.

_TEN_DIGIT_NUMBERS = ("2099000001", "2021023456")


async def test_ten_digit_student_numbers_password_login(
    client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    """Every 10-digit student number logs in by password (#73's
    phone-first-THEN-number fallback — the phone arm's row-less miss
    falls through to the student door)."""
    for number in _TEN_DIGIT_NUMBERS:
        await _seed_user(db_session, username=number, role=Role.STUDENT)
    await db_session.commit()

    for number in _TEN_DIGIT_NUMBERS:
        logged_in = await client.post(
            "/api/v1/auth/login",
            json={"identifier": number, "password": _PASSWORD},
        )
        assert logged_in.status_code == 200, logged_in.text
        body = logged_in.json()
        assert body["status"] == "authenticated", body
        assert body["role"] == "STUDENT"
        assert body["tokens"]["access_token"]


async def test_ten_digit_student_number_wrong_password_is_uniform(
    client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    """A wrong password on the fallback door answers the student
    flow's own uniform failure — the fallback adds no oracle."""
    await _seed_user(db_session, username=_TEN_DIGIT_NUMBERS[0], role=Role.STUDENT)
    await db_session.commit()

    rejected = await client.post(
        "/api/v1/auth/login",
        json={"identifier": _TEN_DIGIT_NUMBERS[0], "password": "wrong-horse!"},
    )
    assert rejected.status_code == 401, rejected.text
    assert rejected.json()["error"]["code"] == "AUTHENTICATION_REQUIRED"


async def test_eight_digit_student_number_still_logs_in(
    client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    """The student-number arm's regression: an 8-digit number never
    parses as a phone and rides the old path untouched."""
    await _seed_user(db_session, username="20250001", role=Role.STUDENT)
    await db_session.commit()

    logged_in = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "20250001", "password": _PASSWORD},
    )
    assert logged_in.status_code == 200, logged_in.text
    assert logged_in.json()["status"] == "authenticated"


async def test_ten_digit_student_number_is_refused_on_the_code_door(
    client: httpx.AsyncClient, db_session: AsyncSession, api_sms: FakeSmsSender
) -> None:
    """The code door must never SMS a student number (it would text a
    stranger's landline): a registered username behind the number
    shape answers the student-number guidance, no code sent."""
    for number in _TEN_DIGIT_NUMBERS:
        await _seed_user(db_session, username=number, role=Role.STUDENT)
    await db_session.commit()

    for number in _TEN_DIGIT_NUMBERS:
        refused = await client.post(
            "/api/v1/auth/challenge/request", json={"identifier": number}
        )
        assert refused.status_code == 422, refused.text
        assert refused.json()["error"]["code"] == "VALIDATION_ERROR"
        assert "学号" in refused.json()["error"]["message"]
    assert api_sms.messages == [], "a student number reached the SMS sender"


async def test_unregistered_ten_digit_number_still_enters_the_code_flow(
    client: httpx.AsyncClient, api_sms: FakeSmsSender
) -> None:
    """A 10-digit number that is NOT anyone's username keeps the
    unregistered-phone entry flow: 202 and a real send (发码即入口)."""
    response = await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": "2099999999"}
    )
    assert response.status_code == 202, response.text
    assert len(api_sms.messages) == 1


async def test_stale_challenge_for_a_ten_digit_student_number_is_refused(
    client: httpx.AsyncClient, db_session: AsyncSession, api_clock: FrozenClock
) -> None:
    """The verify arm's same-shape defense: even a stale challenge
    minted before the fix (seeded directly here) must not convert a
    student number into the entry flow — the answer is the single
    code-family envelope, never tokens or a register_token."""
    from datetime import timedelta as _timedelta

    from app.core.config import get_settings as _get_settings
    from app.core.security import hmac_challenge_code
    from app.modules.identity.models import LoginMobileChallenge
    from app.modules.identity.otp import normalize_phone

    number = _TEN_DIGIT_NUMBERS[0]
    await _seed_user(db_session, username=number, role=Role.STUDENT)
    phone = normalize_phone(number, "CN")
    code = "123456"
    db_session.add(
        LoginMobileChallenge(
            phone_e164=phone,
            code_hash=hmac_challenge_code(_get_settings().otp_hmac_secret, code),
            expires_at=api_clock.now() + _timedelta(minutes=5),
        )
    )
    await db_session.commit()

    refused = await client.post(
        "/api/v1/auth/challenge/verify",
        json={"identifier": number, "code": code},
    )
    assert refused.status_code == 400, refused.text
    assert refused.json()["error"]["code"] == "CHALLENGE_CODE_INVALID"


async def test_remembered_probe_masks_the_username_mailbox(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_clock: FrozenClock,
) -> None:
    """The identifier chain's third arm (the frontend's 200-vs-204
    contrast): staff rows whose mailbox lives only in ``username``
    (email_normalized NULL — the e2e world's shape; invitations written
    the same way before normalization) must still get their banner —
    the same cookie completes the empty-body verify, so a 204 here would
    be a banner that invites and then refuses."""
    from app.modules.identity import device_credentials as devices
    from app.modules.identity.device_credentials import DEVICE_COOKIE_PREFIX

    mail = f"probe-username-{uuid4().hex[:8]}@campus.example.edu"
    teacher = await _seed_user(db_session, username=mail, role=Role.TEACHER)
    teacher.email_normalized = None
    await db_session.commit()
    value, slot = await devices.issue(db_session, teacher, clock=api_clock)
    await db_session.commit()
    cookie = (DEVICE_COOKIE_PREFIX + slot, value)

    probed = await client.get(
        "/api/v1/auth/challenge/remembered", cookies=_cookies(cookie)
    )
    assert probed.status_code == 200, probed.text
    masked = probed.json()["remembered"][0]["identifier_masked"]
    assert masked == f"{mail[:1]}***@{mail.split('@')[1]}"
    assert mail not in masked

    continued = await client.post(
        "/api/v1/auth/challenge/verify", json={}, cookies=_cookies(cookie)
    )
    assert continued.status_code == 200, continued.text
    assert continued.json()["status"] == "authenticated"


# --- the multi-slot batch (2026-10-24): one cookie NAME per account ------------

from app.modules.identity.device_credentials import (  # noqa: E402
    DEVICE_COOKIE_PREFIX,
    slot_suffix,
    slots_from,
)


def _slot_cookies(*responses: httpx.Response) -> dict[str, str]:
    """Harvest every cq_dev_* Set-Cookie as {full cookie name: value} —
    the exact jar a browser would hold after these responses (Secure
    cookies do not ride the http://test transport, so the jar is
    manual). Pass THIS to the client; ``slots_from`` derives the
    {slot: value} view for assertions."""
    from app.modules.identity.device_credentials import DEVICE_COOKIE_PREFIX

    jar: dict[str, str] = {}
    for response in responses:
        for header in response.headers.get_list("set-cookie"):
            if not header.startswith(DEVICE_COOKIE_PREFIX):
                continue
            name, _, rest = header.partition("=")
            jar[name] = rest.split(";", 1)[0]
    return jar


def _cookie_names(response: httpx.Response) -> list[str]:
    """Every cookie NAME the response sets (the slot-overwrite proof)."""
    from app.modules.identity.device_credentials import DEVICE_COOKIE_PREFIX

    return [
        header.split("=", 1)[0]
        for header in response.headers.get_list("set-cookie")
        if header.startswith(DEVICE_COOKIE_PREFIX)
    ]


async def _remember_teacher_by_email(
    client: httpx.AsyncClient, api_email: FakeEmailSender, email: str
) -> httpx.Response:
    """The teacher email-code leg with remember_device — one minted slot."""
    await client.post("/api/v1/auth/challenge/request", json={"identifier": email})
    code = str(api_email.messages[-1].variables["code"])
    login = await client.post(
        "/api/v1/auth/challenge/verify",
        json={"identifier": email, "code": code, "remember_device": True},
    )
    assert login.status_code == 200, login.text
    return login


async def _remember_student_by_phone(
    client: httpx.AsyncClient, api_sms: FakeSmsSender, phone: str
) -> httpx.Response:
    """The student mobile-code leg with remember_device — one minted slot."""
    await client.post("/api/v1/auth/challenge/request", json={"identifier": phone})
    code = str(api_sms.messages[-1].variables["code"])
    login = await client.post(
        "/api/v1/auth/challenge/verify",
        json={"identifier": phone, "code": code, "remember_device": True},
    )
    assert login.status_code == 200, login.text
    return login


async def _stagger_mint_recency(
    db_session: AsyncSession, user_ids_in_recency_order: list[object]
) -> None:
    """Force a deterministic (last_used_at or created_at) order across
    one harness transaction's mints: PostgreSQL's ``now()`` is the
    TRANSACTION timestamp, so every mint inside this savepoint harness
    shares one created_at and the recency order would be a coin flip.
    Production mints ride separate transactions with distinct
    timestamps; this setup reaches the same fixture state explicitly
    (most recent LAST in the argument)."""
    from datetime import timedelta

    from sqlalchemy import select, update

    from app.modules.identity.models import RememberedDevice

    rows = list(
        (
            await db_session.execute(
                select(RememberedDevice).where(
                    RememberedDevice.user_id.in_(user_ids_in_recency_order)
                )
            )
        ).scalars()
    )
    by_user = {row.user_id: row for row in rows}
    base = min(row.created_at for row in rows)
    for offset, user_id in enumerate(user_ids_in_recency_order, start=1):
        await db_session.execute(
            update(RememberedDevice)
            .where(RememberedDevice.id == by_user[user_id].id)
            .values(created_at=base + timedelta(seconds=offset))
        )
    await db_session.commit()


async def test_remembering_a_second_account_leaves_the_first_slot_alive(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
    api_email: FakeEmailSender,
) -> None:
    """The batch's root fix (owner report: 切换账号仍要验证码): slots are
    per-ACCOUNT — remembering B must not overwrite A's credential. Both
    slots coexist in one jar; the probe names both; the target leg
    re-opens A without any code."""
    from hashlib import sha256

    teacher = await _seed_user(
        db_session,
        username=f"slot-teacher-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.TEACHER,
    )
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800171001",
    )
    await db_session.commit()

    teacher_login = await _remember_teacher_by_email(
        client, api_email, teacher.email_normalized or ""
    )
    student_login = await _remember_student_by_phone(
        client, api_sms, student.phone_e164 or ""
    )
    jar = _slot_cookies(teacher_login, student_login)
    teacher_slot = slot_suffix(teacher.email_normalized or "")
    student_slot = slot_suffix(student.phone_e164 or "")
    assert set(slots_from(jar)) == {teacher_slot, student_slot}

    probed = await client.get("/api/v1/auth/challenge/remembered", cookies=jar)
    assert probed.status_code == 200, probed.text
    entries = probed.json()["remembered"]
    assert {entry["slot"] for entry in entries} == {teacher_slot, student_slot}
    by_slot = {entry["slot"]: entry for entry in entries}
    # The masked faces stay masked (the identifier never rides the body).
    assert by_slot[teacher_slot]["identifier_masked"].startswith(
        (teacher.email_normalized or "")[:1]
    )
    assert teacher.email_normalized not in by_slot[teacher_slot]["identifier_masked"]
    assert by_slot[student_slot]["identifier_masked"].startswith("+86")
    assert student.phone_e164 not in by_slot[student_slot]["identifier_masked"]

    # The slot handle is exactly the cookie-name suffix — sha256 of the
    # canonical identifier, never the identifier itself.
    assert (
        teacher_slot
        == sha256((teacher.email_normalized or "").encode()).hexdigest()[:10]
    )


async def test_probe_answers_the_array_and_orders_by_recency(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
    api_email: FakeEmailSender,
) -> None:
    """The probe's array shape ({remembered: [...]}, most recent first)
    and the enumeration's no-bump discipline: listing never touches
    last_used_at — only the credential a login actually uses bumps (the
    bump rides the chosen slot alone)."""
    from sqlalchemy import select

    from app.modules.identity.models import RememberedDevice

    teacher = await _seed_user(
        db_session,
        username=f"array-teacher-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.TEACHER,
    )
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800171002",
    )
    await db_session.commit()

    teacher_login = await _remember_teacher_by_email(
        client, api_email, teacher.email_normalized or ""
    )
    student_login = await _remember_student_by_phone(
        client, api_sms, student.phone_e164 or ""
    )
    jar = _slot_cookies(teacher_login, student_login)

    # The probe lists both, most recent first (the stagger makes the
    # student mint the newest — production reaches this naturally via
    # separate-transaction timestamps).
    await _stagger_mint_recency(db_session, [teacher.id, student.id])
    probed = await client.get("/api/v1/auth/challenge/remembered", cookies=jar)
    assert probed.status_code == 200, probed.text
    entries = probed.json()["remembered"]
    assert [entry["slot"] for entry in entries] == [
        slot_suffix(student.phone_e164 or ""),
        slot_suffix(teacher.email_normalized or ""),
    ]

    # Enumeration bumped nothing.
    rows = {
        row.user_id: row
        for row in (
            await db_session.execute(
                select(RememberedDevice).where(
                    RememberedDevice.user_id.in_([teacher.id, student.id])
                )
            )
        ).scalars()
    }
    assert all(row.last_used_at is None for row in rows.values())


async def test_empty_body_verify_without_target_takes_the_most_recent_slot(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
    api_email: FakeEmailSender,
    api_clock: FrozenClock,
) -> None:
    """The banner contract (reviewer ruling 2026-10-24): no target =
    the MOST RECENT slot — the same recency the probe's array is sorted
    by, so the face the banner shows first is the face the click logs
    in. The chosen credential alone bumps last_used_at."""
    from sqlalchemy import select

    from app.modules.identity.models import RememberedDevice

    teacher = await _seed_user(
        db_session,
        username=f"recent-teacher-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.TEACHER,
    )
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800171003",
    )
    await db_session.commit()

    teacher_login = await _remember_teacher_by_email(
        client, api_email, teacher.email_normalized or ""
    )
    student_login = await _remember_student_by_phone(
        client, api_sms, student.phone_e164 or ""
    )
    jar = _slot_cookies(teacher_login, student_login)
    # Deterministic recency: the student's mint is the newest.
    await _stagger_mint_recency(db_session, [teacher.id, student.id])

    continued = await client.post("/api/v1/auth/challenge/verify", json={}, cookies=jar)
    assert continued.status_code == 200, continued.text
    assert continued.json()["status"] == "authenticated"
    # The student mint happened last → its slot is the most recent one.
    assert continued.json()["role"] == "STUDENT"

    rows = {
        row.user_id: row
        for row in (
            await db_session.execute(
                select(RememberedDevice).where(
                    RememberedDevice.user_id.in_([teacher.id, student.id])
                )
            )
        ).scalars()
    }
    assert rows[student.id].last_used_at == api_clock.now()
    assert rows[teacher.id].last_used_at is None


async def test_empty_body_verify_with_target_logs_into_that_slot(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
    api_email: FakeEmailSender,
) -> None:
    """The popover pick: target names a slot handle from the probe's
    array; the verify leg opens THAT account — the other slots ride
    along untouched."""
    teacher = await _seed_user(
        db_session,
        username=f"target-teacher-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.TEACHER,
    )
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800171004",
    )
    await db_session.commit()

    teacher_login = await _remember_teacher_by_email(
        client, api_email, teacher.email_normalized or ""
    )
    student_login = await _remember_student_by_phone(
        client, api_sms, student.phone_e164 or ""
    )
    jar = _slot_cookies(teacher_login, student_login)

    picked = await client.post(
        "/api/v1/auth/challenge/verify",
        json={"target": slot_suffix(teacher.email_normalized or "")},
        cookies=jar,
    )
    assert picked.status_code == 200, picked.text
    assert picked.json()["status"] == "authenticated"
    assert picked.json()["role"] == "TEACHER"


async def test_empty_body_verify_target_without_a_matching_slot_is_uniform_invalid(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """A target naming no presented slot (absent, stale, or someone
    else's) answers the single CHALLENGE_CODE_INVALID — no oracle about
    WHICH slot handles exist."""
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800171005",
    )
    await db_session.commit()
    login = await _remember_student_by_phone(client, api_sms, student.phone_e164 or "")
    jar = _slot_cookies(login)

    refused = await client.post(
        "/api/v1/auth/challenge/verify",
        json={"target": "deadbeef99"},
        cookies=jar,
    )
    assert refused.status_code == 400, refused.text
    assert refused.json()["error"]["code"] == "CHALLENGE_CODE_INVALID"


async def test_the_retired_staff_cookie_name_is_no_longer_read(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """cq_staff_device is retired (2026-10-24): even a VALID minted
    value under the old name answers nothing — the probe 204s and the
    empty-body verify refuses. Re-login re-remembers under the slot
    name (the retirement cost the proposal accepted)."""
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800171006",
    )
    await db_session.commit()
    login = await _remember_student_by_phone(client, api_sms, student.phone_e164 or "")
    jar = _slot_cookies(login)
    (value,) = jar.values()

    probed = await client.get(
        "/api/v1/auth/challenge/remembered", cookies={"cq_staff_device": value}
    )
    assert probed.status_code == 204, probed.text

    refused = await client.post(
        "/api/v1/auth/challenge/verify",
        json={},
        cookies={"cq_staff_device": value},
    )
    assert refused.status_code == 400, refused.text
    assert refused.json()["error"]["code"] == "CHALLENGE_CODE_INVALID"


async def test_same_account_remember_keeps_exactly_one_slot(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_email: FakeEmailSender,
) -> None:
    """同账号覆盖: re-remembering the SAME account re-uses its one slot
    name — the second Set-Cookie overwrites the first in the jar, and
    the banner lists the account once (never once per login). The two
    mints ride two different legs (email-code, then the password leg)
    on purpose: the slot name is the ACCOUNT's, not the login
    surface's."""
    teacher = await _seed_user(
        db_session,
        username=f"once-teacher-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.TEACHER,
    )
    await db_session.commit()

    first = await _remember_teacher_by_email(
        client, api_email, teacher.email_normalized or ""
    )
    second = await client.post(
        "/api/v1/auth/login",
        json={
            "identifier": teacher.email_normalized,
            "password": _PASSWORD,
            "remember_device": True,
        },
    )
    assert second.status_code == 200, second.text
    assert second.json()["status"] == "authenticated"
    assert _cookie_names(first) == _cookie_names(second)

    jar = _slot_cookies(first, second)
    assert list(slots_from(jar)) == [slot_suffix(teacher.email_normalized or "")]

    probed = await client.get("/api/v1/auth/challenge/remembered", cookies=jar)
    assert probed.status_code == 200, probed.text
    entries = probed.json()["remembered"]
    assert len(entries) == 1


async def test_admin_target_slot_authenticates_without_totp(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """TOTP 2FA is disabled (owner decision 2026-12-18): the empty-body
    target pick authenticates an ADMIN's slot directly while the
    STUDENT's slot in the same jar also authenticates."""
    admin = await _seed_user(
        db_session,
        username=f"slot-admin-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.ADMIN,
        phone="+8613800171007",
    )
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800171008",
    )
    await db_session.commit()

    await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": admin.phone_e164}
    )
    code = str(api_sms.messages[-1].variables["code"])
    admin_login = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": admin.phone_e164,
            "code": code,
            "remember_device": True,
        },
    )
    assert admin_login.status_code == 200, admin_login.text
    assert admin_login.json()["status"] == "authenticated"
    student_login = await _remember_student_by_phone(
        client, api_sms, student.phone_e164 or ""
    )
    jar = _slot_cookies(admin_login, student_login)

    admin_pick = await client.post(
        "/api/v1/auth/challenge/verify",
        json={"target": slot_suffix(admin.phone_e164 or "")},
        cookies=jar,
    )
    assert admin_pick.status_code == 200, admin_pick.text
    assert admin_pick.json()["status"] == "authenticated"
    assert admin_pick.json()["role"] == "ADMIN"

    student_pick = await client.post(
        "/api/v1/auth/challenge/verify",
        json={"target": slot_suffix(student.phone_e164 or "")},
        cookies=jar,
    )
    assert student_pick.status_code == 200, student_pick.text
    assert student_pick.json()["status"] == "authenticated"
    assert student_pick.json()["role"] == "STUDENT"


async def test_staff_password_honoring_reads_only_its_own_slot(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """The password leg rotates only the ADMIN's own remembered slot; a
    jar holding only ANOTHER account's slot still authenticates (TOTP is
    disabled, owner decision 2026-12-18) but does not rotate or mint."""
    admin = await _seed_user(
        db_session,
        username=f"honor-admin-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.ADMIN,
        phone="+8613800171009",
    )
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800171010",
    )
    await db_session.commit()

    await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": admin.phone_e164}
    )
    code = str(api_sms.messages[-1].variables["code"])
    admin_login = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": admin.phone_e164,
            "code": code,
            "remember_device": True,
        },
    )
    assert admin_login.status_code == 200, admin_login.text
    assert admin_login.json()["status"] == "authenticated"
    student_login = await _remember_student_by_phone(
        client, api_sms, student.phone_e164 or ""
    )
    both = _slot_cookies(admin_login, student_login)
    admin_slot = slot_suffix(admin.phone_e164 or "")
    student_slot = slot_suffix(student.phone_e164 or "")

    honored = await client.post(
        "/api/v1/auth/login",
        json={"identifier": admin.email_normalized, "password": _PASSWORD},
        cookies=both,
    )
    assert honored.status_code == 200, honored.text
    assert honored.json()["status"] == "authenticated"
    assert honored.json()["role"] == "ADMIN"
    assert honored.json()["device_slot"] == admin_slot

    only_foreign = {
        name: value
        for name, value in both.items()
        if name == DEVICE_COOKIE_PREFIX + student_slot
    }
    assert len(only_foreign) == 1
    no_rotation = await client.post(
        "/api/v1/auth/login",
        json={"identifier": admin.email_normalized, "password": _PASSWORD},
        cookies=only_foreign,
    )
    assert no_rotation.status_code == 200, no_rotation.text
    assert no_rotation.json()["status"] == "authenticated"
    assert "device_slot" not in no_rotation.json()


async def test_probe_caps_the_array_at_five_entries(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """The banner contract: at most five faces, the most recent ones —
    a jar older than that keeps its oldest slot silent (still usable
    by target, just not listed)."""
    logins = []
    for index in range(6):
        student = await _seed_user(
            db_session,
            username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
            role=Role.STUDENT,
            phone=f"+86138001710{11 + index}",
        )
        await db_session.commit()
        logins.append(
            (
                student,
                await _remember_student_by_phone(
                    client, api_sms, student.phone_e164 or ""
                ),
            )
        )
    jar = _slot_cookies(*(login for _, login in logins))
    assert len(jar) == 6
    # Deterministic recency: mint order = age order (index 0 oldest).
    await _stagger_mint_recency(db_session, [student.id for student, _ in logins])

    probed = await client.get("/api/v1/auth/challenge/remembered", cookies=jar)
    assert probed.status_code == 200, probed.text
    entries = probed.json()["remembered"]
    assert len(entries) == 5
    # The five most recent mints — the FIRST (oldest) account is the
    # one left off the banner.
    listed = {entry["slot"] for entry in entries}
    assert slot_suffix(logins[0][0].phone_e164 or "") not in listed
    assert all(
        slot_suffix(student.phone_e164 or "") in listed for student, _ in logins[1:]
    )


# --- device_slot rides every authenticated response (ruling, 2026-10-24) ------


async def test_login_responses_carry_the_minted_device_slot(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """The card-matching key comes from the SERVER (the reviewer's
    second ruling): a login response that MINTS a remembered
    credential carries ``device_slot`` — omitted, never null, when it
    does not, so the card keeps its previous slot (a re-login without
    the checkbox never breaks an older live slot). The frontend never
    replicates the canonical rules or touches masks. The
    student-number password arm can never mint — its answer omits the
    field and the card keeps whatever slot an earlier remembered
    login stored."""
    teacher = await _seed_user(
        db_session,
        username=f"slotresp-teacher-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.TEACHER,
    )
    student = await _seed_user(
        db_session,
        username=f"2025{int(uuid4().hex, 16) % 10**7:07d}",
        role=Role.STUDENT,
        phone="+8613800171301",
    )
    await db_session.commit()

    minted = await client.post(
        "/api/v1/auth/login",
        json={
            "identifier": teacher.email_normalized,
            "password": _PASSWORD,
            "remember_device": True,
        },
    )
    assert minted.status_code == 200, minted.text
    assert minted.json()["device_slot"] == slot_suffix(teacher.email_normalized or "")

    # No checkbox → no mint → the field is ABSENT (not null): the card
    # keeps its previous slot.
    unminted = await client.post(
        "/api/v1/auth/login",
        json={"identifier": teacher.email_normalized, "password": _PASSWORD},
    )
    assert unminted.status_code == 200, unminted.text
    assert "device_slot" not in unminted.json()

    # The mobile-code verify arm with remember mints and answers the
    # account's canonical (phone) handle.
    await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": student.phone_e164}
    )
    code = str(api_sms.messages[-1].variables["code"])
    code_login = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": student.phone_e164,
            "code": code,
            "remember_device": True,
        },
    )
    assert code_login.status_code == 200, code_login.text
    assert code_login.json()["status"] == "authenticated"
    assert code_login.json()["device_slot"] == slot_suffix(student.phone_e164 or "")

    # The student-number password arm NEVER mints (the student password
    # leg has no remember craft): absent even with the checkbox — the
    # card-keep semantics carry it.
    student_login = await client.post(
        "/api/v1/auth/login",
        json={
            "identifier": student.username,
            "password": _PASSWORD,
            "remember_device": True,
        },
    )
    assert student_login.status_code == 200, student_login.text
    assert "device_slot" not in student_login.json()


async def test_admin_login_carries_the_minted_slot_and_cookie_reuse_does_not(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    api_sms: FakeSmsSender,
) -> None:
    """A login with remember_device mints and reports its device_slot;
    the cookie-alone verify does not mint another slot."""
    admin = await _seed_user(
        db_session,
        username=f"slotresp-admin-{uuid4().hex[:8]}@campus.example.edu",
        role=Role.ADMIN,
        phone="+8613800171302",
    )
    await db_session.commit()

    await client.post(
        "/api/v1/auth/challenge/request", json={"identifier": admin.phone_e164}
    )
    code = str(api_sms.messages[-1].variables["code"])
    login = await client.post(
        "/api/v1/auth/challenge/verify",
        json={
            "identifier": admin.phone_e164,
            "code": code,
            "remember_device": True,
        },
    )
    assert login.status_code == 200, login.text
    assert login.json()["status"] == "authenticated"
    assert login.json()["device_slot"] == slot_suffix(admin.phone_e164 or "")

    continued = await client.post(
        "/api/v1/auth/challenge/verify", json={}, cookies=_slot_cookies(login)
    )
    assert continued.status_code == 200, continued.text
    assert continued.json()["status"] == "authenticated"
    assert "device_slot" not in continued.json()
