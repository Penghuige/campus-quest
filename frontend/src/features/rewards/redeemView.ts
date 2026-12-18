/**
 * Pure redemption-surface views (spec §16/§16.1/§16.2, §32; patterns
 * §3/§6/§15). Every function maps SERVER verdicts onto display shapes —
 * no business rule is recomputed here:
 *
 * - the shelf card states read the server's own `window_open` verdict
 *   and the item's `stock` count verbatim (spendability is NEVER
 *   pre-judged client-side; the server's INSUFFICIENT_POINTS is the
 *   teacher — patterns §3 "redemption eligibility");
 * - conflict copy branches on `error.code` only, never on message text;
 * - lifecycle labels map the backend `RewardRedemption.status` values
 *   to product wording (design §9: no raw enum names).
 */
import { COPY_GENERIC_FAIL, COPY_NETWORK_FAIL, COPY_SERVICE_FAIL, isApiError, isKnownErrorCode, isSystemErrorCode } from "@/lib/errors";
import { formatDeadlineDateTime, BUSINESS_TIME_CONFIG } from "@/lib/time";

import type { RewardItemDto, WalletDto } from "@/lib/api/points";

// --- shelf card ------------------------------------------------------------------

/** The display state of one catalogue row, from server verdicts only. */
export type RewardShelfState = "redeemable" | "out-of-stock" | "window-closed";

export interface RewardShelfView {
  state: RewardShelfState;
  /** Badge text for the state (color is supplemental; design §9). */
  stateLabel: string;
  /** Stock line; null when the server says unbounded (stock=null). */
  stockLabel: string | null;
  /** Redemption-window line; null when the item has no time bounds. */
  windowLabel: string | null;
}

/** Scarcity threshold for the 仅剩 wording (presentation choice only). */
export const LOW_STOCK_THRESHOLD = 5;

/**
 * The shelf card for one item. Window verdict FIRST (a closed window is
 * the server's gate regardless of stock), then stock — both fields are
 * read verbatim from the DTO.
 */
export function rewardShelfView(item: RewardItemDto): RewardShelfView {
  let state: RewardShelfState = "redeemable";
  let stateLabel = "可兑换";
  if (!item.window_open) {
    state = "window-closed";
    stateLabel = "暂不可兑换";
  } else if (item.stock === 0) {
    state = "out-of-stock";
    stateLabel = "已兑完";
  }

  let stockLabel: string | null = null;
  if (item.stock === null) {
    stockLabel = "库存充足";
  } else if (item.stock > 0) {
    stockLabel =
      item.stock <= LOW_STOCK_THRESHOLD
        ? `仅剩 ${item.stock} 件`
        : `剩余 ${item.stock} 件`;
  }

  return {
    state,
    stateLabel,
    stockLabel,
    windowLabel: rewardWindowLabel(item),
  };
}

/** One-sided or bounded window text; null when the item is always open. */
export function rewardWindowLabel(
  item: Pick<RewardItemDto, "available_from" | "available_until">,
): string | null {
  const from = item.available_from === null ? null : formatWindowBound(item.available_from);
  const until = item.available_until === null ? null : formatWindowBound(item.available_until);
  if (from !== null && until !== null) {
    return `兑换窗口 ${from} – ${until}`;
  }
  if (from !== null) {
    return `${from} 起可兑换`;
  }
  if (until !== null) {
    return `${until} 截止`;
  }
  return null;
}

function formatWindowBound(iso: string): string {
  return formatDeadlineDateTime(Date.parse(iso), BUSINESS_TIME_CONFIG);
}

// --- next-reward progress + tile CTA (rewards page hero, plan-13 T1) --------

/**
 * The rewards page's "还差多少能兑换什么" strip. Distance is measured
 * from SPENDABLE points — the figure that actually gates a redemption
 * (the dashboard's `pointsProgressView` uses the available balance for
 * ITS headline; here the P2 ruling makes spendable the one dominant
 * number, so the progress reads off the same figure). Candidates are the
 * server's own purchasable verdicts (window open, stock remaining);
 * cheapest wins. Null when nothing is purchasable — the shelf's empty
 * state already says so.
 */
export interface NextRewardView {
  rewardName: string;
  rewardCost: number;
  /** Points still needed; null when the reward is already affordable. */
  remainingPoints: number | null;
  /** Spendable / cost, clamped to 0..1 (display only). */
  ratio: number;
}

export function nextRewardView(
  spendablePoints: number,
  rewards: RewardItemDto[],
): NextRewardView | null {
  const target = rewards
    .filter(
      (item) =>
        item.window_open &&
        item.point_cost > 0 &&
        (item.stock === null || item.stock > 0),
    )
    .reduce<RewardItemDto | null>(
      (best, item) =>
        best === null || item.point_cost < best.point_cost ? item : best,
      null,
    );
  if (target === null) {
    return null;
  }
  const remaining = Math.max(target.point_cost - spendablePoints, 0);
  return {
    rewardName: target.name,
    rewardCost: target.point_cost,
    remainingPoints: remaining === 0 ? null : remaining,
    ratio: Math.min(spendablePoints / target.point_cost, 1),
  };
}

/**
 * The tile's call-to-action. Window/stock stay the server's verdicts
 * (rewardShelfView); the SPENDABLE shortfall is a presentation read of
 * the wallet's own server-verbatim figure, never a client-side
 * re-judgment of eligibility — the backend stays authoritative and the
 * typed INSUFFICIENT_POINTS conflict still answers any stale-wallet
 * attempt. `spendablePoints` is null while the wallet has not loaded:
 * then the button keeps the pre-plan-13 behavior (enabled; the typed
 * conflict teaches).
 */
export type RewardCtaView =
  | { kind: "redeem" }
  | { kind: "insufficient"; missingPoints: number }
  | { kind: "unavailable" };

export function rewardCtaView(
  item: RewardItemDto,
  spendablePoints: number | null,
): RewardCtaView {
  if (rewardShelfView(item).state !== "redeemable") {
    return { kind: "unavailable" };
  }
  if (spendablePoints !== null && spendablePoints < item.point_cost) {
    return { kind: "insufficient", missingPoints: item.point_cost - spendablePoints };
  }
  return { kind: "redeem" };
}

// --- typed conflict copy ----------------------------------------------------------

/** Presentation view of one failed redemption attempt. */
export interface RedeemErrorView {
  message: string;
  requestId: string | null;
}

/** Stable zh-CN copy for the §16.1 redeem-gate codes (patterns §15). */
export const REDEEM_ERROR_TEXT: Record<string, string> = {
  INSUFFICIENT_POINTS: "可花费积分不足（积分可能仍在兑换申请中冻结），本次未扣除积分",
  REWARD_OUT_OF_STOCK: "该奖励已全部兑完，请看看其他奖励",
  REDEMPTION_LIMIT_REACHED: "本学期该奖励的兑换次数已达上限",
  RATE_LIMITED: "操作过于频繁，请稍后再试",
};

const REDEEM_SYSTEM_ERROR_TEXT = COPY_SERVICE_FAIL;
const REDEEM_GENERIC_ERROR_TEXT = COPY_GENERIC_FAIL;
export const REDEEM_NETWORK_ERROR_TEXT = COPY_NETWORK_FAIL;

/**
 * Typed copy for a failed redeem POST. Branches on `error.code` only:
 * mapped gate codes -> stable copy; system codes and registry drift ->
 * safe generic + request id; any other known business code -> the
 * backend's own Chinese message as fallback display; non-ApiError ->
 * connectivity line.
 */
export function describeRedeemError(error: unknown): RedeemErrorView {
  if (!isApiError(error)) {
    return { message: REDEEM_NETWORK_ERROR_TEXT, requestId: null };
  }
  const mapped = REDEEM_ERROR_TEXT[error.code];
  if (mapped !== undefined) {
    return { message: mapped, requestId: null };
  }
  if (isSystemErrorCode(error.code)) {
    return { message: REDEEM_SYSTEM_ERROR_TEXT, requestId: error.requestId };
  }
  if (isKnownErrorCode(error.code)) {
    return { message: error.message || REDEEM_GENERIC_ERROR_TEXT, requestId: null };
  }
  return { message: REDEEM_GENERIC_ERROR_TEXT, requestId: error.requestId };
}

// --- lifecycle labels -------------------------------------------------------------

export interface RedemptionStatusView {
  label: string;
  tone: "info" | "success" | "danger";
}

/**
 * Product wording for the backend redemption statuses (spec §16.2;
 * design §9: text always, no raw enum names). Unknown values degrade to
 * a calm neutral label rather than the raw string.
 */
export function redemptionStatusView(status: string): RedemptionStatusView {
  switch (status) {
    case "REQUESTED":
      return { label: "待审核", tone: "info" };
    case "UNDER_REVIEW":
      return { label: "审核中", tone: "info" };
    case "APPROVED":
      return { label: "已通过", tone: "success" };
    case "REJECTED":
      return { label: "未通过", tone: "danger" };
    case "FULFILLED":
      return { label: "已发放", tone: "success" };
    default:
      return { label: "处理中", tone: "info" };
  }
}

// --- idempotency keys --------------------------------------------------------------

/**
 * Mint one advisory Idempotency-Key (spec §32). FRESH PER ATTEMPT: the
 * backend accepts but does NOT dedupe on the header in V1, so a retry
 * after a typed conflict is a new logical attempt and carries a new key
 * (see points/api.ts `redeemReward` for the contract note).
 */
export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Exotic-runtime fallback: best-effort randomness is acceptable while
  // the header stays advisory.
  return `cq-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

/**
 * The balance hero's quiet line (defect #10, QA 2026-10-03): the two
 * balance labels 可用积分 (available) and 可花费 (spendable = available
 * − frozen) are DISTINCT quantities, but they read as a duplicated
 * balance whenever nothing is frozen — the numbers are then literally
 * equal. The metric keeps 可花费 (the redemption-actionable one); the
 * quiet line carries 可用积分 only when the two actually diverge,
 * where the difference (frozen redemption requests) gives it meaning.
 *
 * 累计获得 uses the NET ranking contribution (`net_earned_points`), the
 * same figure as the growth page and rankings; the gross
 * `earned_points` stays an internal/audit projection.
 */
export function balanceQuietView(
  balance: Pick<
    WalletDto,
    "available_points" | "spendable_points" | "net_earned_points"
  >,
): string {
  const prefix =
    balance.available_points === balance.spendable_points
      ? ""
      : `可用积分 ${balance.available_points} · `;
  return `${prefix}累计获得 ${balance.net_earned_points}`;
}
