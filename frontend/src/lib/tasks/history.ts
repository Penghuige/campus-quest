/**
 * Pure partitioning for the My Tasks page: open work (revisions first,
 * then earliest deadline) followed by terminal history in server order.
 */
import type { MyClaimDto } from "@/lib/api/tasks";
import { isActiveClaim, isRevisionClaim } from "@/lib/tasks/display";

export interface ClaimsHistoryPartition {
  open: MyClaimDto[];
  history: MyClaimDto[];
}

export function partitionClaimsHistory(claims: MyClaimDto[]): ClaimsHistoryPartition {
  const open = claims
    .filter((claim) => isActiveClaim(claim.status) || isRevisionClaim(claim.status))
    .sort((a, b) => {
      const aRevision = isRevisionClaim(a.status) ? 0 : 1;
      const bRevision = isRevisionClaim(b.status) ? 0 : 1;
      if (aRevision !== bRevision) {
        return aRevision - bRevision;
      }
      return a.deadline_at.localeCompare(b.deadline_at);
    });
  const history = claims.filter(
    (claim) => !isActiveClaim(claim.status) && !isRevisionClaim(claim.status),
  );
  return { open, history };
}
