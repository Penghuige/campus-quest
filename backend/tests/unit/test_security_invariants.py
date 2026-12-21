"""Static and wiring guards for security invariants that CI previously missed.

1. Every ``.set_cookie(...)`` call under ``app/`` must pass an explicit
   ``path=`` keyword so RFC 6265 default request-URI directory scoping can
   never silently split cookies across endpoints.
2. Every ``/api/v1/auth/*`` mutating route and ``/health/*`` route must be
   explicitly classified (rate-limited, CSRF-protected, admin-guarded, or
   exempted with a documented reason), so a new unauthenticated endpoint
   cannot slip in unthrottled or unguarded.
"""

from __future__ import annotations

import ast
from pathlib import Path

from fastapi.routing import APIRoute

from app.main import create_app

_BACKEND_APP = Path(__file__).resolve().parents[2] / "app"

# Explicit contract for /health/* routes and /api/v1/auth/* mutating routes.
_AUTH_MUTATION_EXEMPTIONS: dict[str, str] = {
    "/api/v1/auth/refresh": "csrf-cookie-or-body-token",
    "/api/v1/auth/logout": "csrf-cookie-or-body-token",
    "/api/v1/auth/mobile-code/register": "single-use-register-token",
    "/api/v1/auth/staff/invitations/accept": "single-use-invitation-token",
}
_HEALTH_ROUTE_POSTURE: dict[str, str] = {
    "/health/live": "public-liveness",
    "/health/ready": "public-readiness",
    "/health/workers": "admin-guarded",
}


def _dependency_names(route: APIRoute) -> set[str]:
    names: set[str] = set()
    stack = [route.dependant]
    while stack:
        node = stack.pop()
        call = node.call
        if call is not None:
            names.add(getattr(call, "__name__", repr(call)))
        stack.extend(node.dependencies)
    return names


def test_every_set_cookie_declares_explicit_path() -> None:
    offenders: list[str] = []
    for path in sorted(_BACKEND_APP.rglob("*.py")):
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Attribute)
                and node.func.attr == "set_cookie"
            ):
                kw_names = {kw.arg for kw in node.keywords if kw.arg is not None}
                if "path" not in kw_names:
                    rel = path.relative_to(_BACKEND_APP)
                    offenders.append(f"{rel}:{node.lineno}")
    assert not offenders, (
        "set_cookie() without explicit path= found (RFC 6265 default path risk): "
        + ", ".join(offenders)
    )


def test_auth_mutations_declare_rate_limit_or_exemption() -> None:
    app = create_app()
    missing: list[str] = []
    for route in app.routes:
        if not isinstance(route, APIRoute):
            continue
        if not route.path.startswith("/api/v1/auth/"):
            continue
        if not (route.methods and (route.methods - {"GET", "HEAD", "OPTIONS"})):
            continue
        if route.path in _AUTH_MUTATION_EXEMPTIONS:
            continue
        deps = _dependency_names(route)
        if "get_rate_limiter" not in deps:
            missing.append(route.path)
    assert not missing, (
        "Auth mutating route(s) missing LimiterDep or explicit exemption: "
        + ", ".join(sorted(missing))
    )


def test_health_routes_are_explicitly_classified() -> None:
    app = create_app()
    seen: dict[str, set[str]] = {}
    for route in app.routes:
        if isinstance(route, APIRoute) and route.path.startswith("/health/"):
            seen[route.path] = _dependency_names(route)
    unclassified = sorted(set(seen) - set(_HEALTH_ROUTE_POSTURE))
    assert set(seen) == set(_HEALTH_ROUTE_POSTURE), (
        f"Unclassified /health/* route(s): {unclassified}"
    )
    for path, posture in _HEALTH_ROUTE_POSTURE.items():
        if posture == "admin-guarded":
            deps = seen[path]
            assert "require_admin_actor" in deps, f"{path} missing require_admin_actor"
            assert "require_management_network_from_store" in deps, (
                f"{path} missing require_management_network_from_store"
            )
