"""Admin-only aggregate counts for the innovation directories.

Read-only: the dashboard shows totals only, never identities. The same
admin + management-network guards as the other ``/admin/ie`` surfaces
apply; these counts carry no TOTP-gated action.
"""

from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict

from app.core.clock import Clock
from app.modules.identity.admin_router import require_management_network_from_store
from app.modules.identity.dependencies import get_business_clock, require_admin_actor
from app.modules.identity.events import Actor
from app.modules.innovation.dependencies import Database, _private_response
from app.modules.innovation.stats_service import catalogue_counts

router = APIRouter(
    prefix="/admin/ie",
    tags=["innovation admin statistics"],
    dependencies=[
        Depends(require_admin_actor),
        Depends(require_management_network_from_store),
        Depends(_private_response),
    ],
)
Admin = Annotated[Actor, Depends(require_admin_actor)]
ClockDep = Annotated[Clock, Depends(get_business_clock)]


class InnovationOverviewResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    projects: int
    mentors: int
    talents: int
    achievements: int


@router.get("/overview", response_model=InnovationOverviewResponse)
async def read_overview(
    db: Database,
    _actor: Admin,
    clock: ClockDep,
) -> InnovationOverviewResponse:
    """Catalogue totals (fixed keys, zero counts carry)."""
    return InnovationOverviewResponse(**await catalogue_counts(db, clock=clock))
