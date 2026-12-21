"""Celery control-ping probe wired into ``WorkerHealthService`` at the root.

Lives under ``app.workers`` (not ``app.core``) so the dependency direction
stays strictly ``workers -> core`` and ``main -> workers/core``; ``core``
never imports the Celery runtime.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from app.core.worker_health import WORKER_PING_TIMEOUT_SECONDS, WorkerPingResult
from app.workers.celery_app import get_celery_app

logger = logging.getLogger(__name__)


async def ping_celery_workers(
    timeout: float = WORKER_PING_TIMEOUT_SECONDS,
) -> WorkerPingResult:
    """Ping all Celery workers through the shared app (bounded)."""

    def _ping() -> list[dict[str, Any]]:
        replies = get_celery_app().control.ping(timeout=timeout)
        return replies or []

    try:
        replies = await asyncio.wait_for(
            asyncio.to_thread(_ping), timeout=timeout + 1.0
        )
    except TimeoutError:
        return WorkerPingResult(ok=False, error="timeout")
    except Exception as exc:  # noqa: BLE001 - diagnostic must fail closed
        logger.warning(
            "worker_health.ping_failed",
            extra={"error_type": type(exc).__name__},
        )
        return WorkerPingResult(ok=False, error="unavailable")

    names: set[str] = set()
    for reply in replies:
        if not isinstance(reply, dict):
            continue
        for name, body in reply.items():
            if isinstance(body, dict) and body.get("ok") == "pong":
                names.add(str(name))
    if not names:
        return WorkerPingResult(ok=False, error="no_workers")
    return WorkerPingResult(ok=True, workers=tuple(sorted(names)))
