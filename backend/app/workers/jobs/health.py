# backend/app/workers/jobs/health.py
"""Foundation job demonstrating the worker pattern (§12 of
docs/quality/backend-engineering.md).

A job is an orchestration shell: it (1) receives IDs and parameters,
(2) constructs its dependencies, (3) calls a service, (4) logs or returns
the result. Workers must not carry an alternate version of domain rules
(design spec §3: Worker must not bypass the Domain/Service layers).

Correlation (§15): jobs RECEIVE `request_id` as an explicit Celery task
argument and thread it through unchanged — they never re-derive or
regenerate it. Celery retries re-invoke the task with the same arguments,
so every retry attempt of one logical operation runs and logs under the
same request_id; the job and the service it calls must therefore be
idempotent so re-execution is safe.
"""

from __future__ import annotations

import logging
from typing import Any

from celery import shared_task

logger = logging.getLogger(__name__)


def run_health_check(request_id: str) -> dict[str, Any]:
    """Service call behind `health_job` — the "call a service" step.

    The plan-01 wiring demonstrator: dependencies stay deliberately
    trivial (no session factory, no adapters from `app.integrations`)
    because this job only proves the wiring and the request-id
    threading; real jobs construct their dependencies and call a
    service method.
    """
    return {"ok": True, "request_id": request_id}


@shared_task(bind=True, name="workers.health_job")
def health_job(self: Any, request_id: str) -> dict[str, Any]:
    """Orchestration shell: params in -> dependencies -> service -> result out.

    `request_id` arrives as a task argument from the caller and is passed
    to the service unchanged; retries reuse it because Celery retries
    replay the original arguments.
    """
    job_id = self.request.id
    logger.info(
        "health_job.start",
        extra={"request_id": request_id, "job_id": job_id},
    )
    result = run_health_check(request_id)
    logger.info(
        "health_job.end",
        extra={"request_id": request_id, "job_id": job_id, "ok": result["ok"]},
    )
    return result


@shared_task(bind=True, name="workers.beat_heartbeat")
def beat_heartbeat_job(self: Any, request_id: str) -> dict[str, Any]:
    """Scheduled heartbeat proving Celery Beat is alive.

    Beat invokes this on the configured cadence; the task writes the
    current instant to Redis (``app.core.worker_health.BEAT_HEARTBEAT_KEY``)
    so ``GET /health/workers`` can distinguish "beat never ran / stopped"
    from "worker responds". Imports stay inside the function (the
    lazy-construction contract: importing this module requires no env).
    """
    from app.core.clock import SystemClock
    from app.core.config import get_settings
    from app.core.worker_health import record_beat_heartbeat

    job_id = self.request.id
    now = SystemClock().now()
    record_beat_heartbeat(now=now, redis_url=get_settings().redis_url)
    result: dict[str, Any] = {
        "ok": True,
        "request_id": request_id,
        "recorded_at": now.isoformat(),
    }
    logger.info(
        "beat_heartbeat.end",
        extra={"request_id": request_id, "job_id": job_id, "ok": True},
    )
    return result
