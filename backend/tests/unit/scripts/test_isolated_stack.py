# backend/tests/unit/scripts/test_isolated_stack.py
"""Tests for ``scripts/isolated-stack.sh`` (pure env/port contract, no docker)."""

from __future__ import annotations

import subprocess
from pathlib import Path

_SCRIPT = Path(__file__).resolve().parents[4] / "scripts" / "isolated-stack.sh"
_REPO = _SCRIPT.parent.parent


def _run(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["bash", str(_SCRIPT), *args],
        cwd=_REPO,
        capture_output=True,
        text=True,
        check=False,
    )


def _parse_exports(text: str) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in text.splitlines():
        prefix = "export "
        assert line.startswith(prefix), line
        name, raw = line[len(prefix) :].split("=", 1)
        assert raw.startswith("'") and raw.endswith("'"), line
        values[name] = raw[1:-1]
    return values


def test_env_slot_one_maps_ports_and_urls() -> None:
    result = _run("env", "1")
    assert result.returncode == 0, result.stderr
    env = _parse_exports(result.stdout)
    assert env["CQ_STACK_SLOT"] == "1"
    assert env["COMPOSE_PROJECT"] == "campusquest-slot-1"
    assert env["CQ_EVIDENCE_PROJECT"] == "campusquest-slot-1-evidence"
    assert env["CQ_E2E_FRONTEND_PORT"] == "3100"
    assert env["CQ_E2E_BACKEND_PORT"] == "8100"
    assert env["CQ_PG_PORT"] == "15532"
    assert env["CQ_REDIS_PORT"] == "6479"
    assert env["CQ_MINIO_PORT"] == "9100"
    assert env["CQ_MINIO_CONSOLE_PORT"] == "9101"
    assert env["CQ_E2E_MINIO_PORT"] == "9102"
    assert env["CQ_REPORT_PORT"] == "8300"
    assert env["CQ_CLAMAV_PORT"] == "3410"
    assert env["CQ_E2E_BASE_URL"] == "https://localhost:3100"
    assert env["CQ_E2E_API_URL"] == "http://localhost:8100/api/v1"
    assert (
        env["CQ_E2E_DATABASE_URL"]
        == "postgresql+asyncpg://test:test@localhost:15532/campusquest_test"
    )
    assert env["CQ_E2E_S3_ENDPOINT_URL"] == "https://localhost:9102"
    assert env["S3_ENDPOINT_URL"] == "http://localhost:9100"
    assert env["CLAMD_PORT"] == "3410"
    assert "https://localhost:3100" in env["MINIO_API_CORS_ALLOW_ORIGIN"]
    assert "http://localhost:3000" in env["MINIO_API_CORS_ALLOW_ORIGIN"]


def test_env_rejects_invalid_slots() -> None:
    for bad in ("0", "21", "abc", ""):
        result = _run("env", bad)
        assert result.returncode != 0, bad


def test_run_exports_slot_env_to_child() -> None:
    result = _run("run", "2", "bash", "-c", "echo $CQ_PG_PORT:$CQ_E2E_API_URL")
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "15632:http://localhost:8200/api/v1"


def test_compose_ports_are_parameterized() -> None:
    compose = (_REPO / "infra" / "docker-compose.yml").read_text(encoding="utf-8")
    for token in (
        '"${CQ_PG_PORT:-15432}:5432"',
        '"${CQ_REDIS_PORT:-6379}:6379"',
        '"${CQ_MINIO_PORT:-9000}:9000"',
        '"${CQ_MINIO_CONSOLE_PORT:-9001}:9001"',
        '"${CQ_E2E_MINIO_PORT:-9002}:9000"',
        '"127.0.0.1:${CQ_REPORT_PORT:-8200}:8200"',
    ):
        assert token in compose, token
    clamav = (_REPO / "infra" / "docker-compose.clamav.yml").read_text(encoding="utf-8")
    assert '"127.0.0.1:${CQ_CLAMAV_PORT:-3310}:3310"' in clamav
