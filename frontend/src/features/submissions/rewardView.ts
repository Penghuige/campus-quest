/**
 * Pure reward display for the claim view (spec §11.2/§42; patterns §3).
 *
 * SERVER-AUTHORITATIVE PIN: every number rendered here is a SERVER
 * value, verbatim — `base_reward_points_snapshot` from the claim DTO.
 * The §9.3 decay ladder (100/80/50/20%) is NEVER computed client-side:
 * the student claim contract carries no lock projection yet, so no tier
 * percentage is displayed at all; when the DTO grows
 * `reward_lock_*`/`current_reward_points` fields, they render verbatim
 * here. Overdue copy deliberately shows NO number (patterns §3: decay
 * settlement is the server's).
 */
import { claimRewardLine } from "@/lib/tasks/display";
import { parseServerInstant } from "@/lib/time";

/** The claim facts the reward view needs (all server-provided). */
export interface RewardClaimFacts {
  status: string;
  base_reward_points_snapshot: number;
  deadline_at: string;
  grace_deadline_at: string;
  /** True when the latest submission failed automated machine validation. */
  machineFailed?: boolean;
  /** Server-provided reward lock projection when available on the DTO. */
  reward_lock_status?: string | null;
  reward_tier_locked?: number | null;
  locked_reward_points?: number | null;
}

export interface RewardStatusView {
  tone: "info" | "success" | "warning" | "muted";
  /** Primary line first; secondary lines follow in order. */
  lines: string[];
}

/**
 * Reward copy per claim state. Pure: same server facts + nowMs in, same
 * view out. Pre-deadline and revision states reuse the §42 non-punitive
 * deadline copy from `tasks/display` (§16 reuse rule).
 */
export function rewardStatusView(claim: RewardClaimFacts, nowMs: number): RewardStatusView {
  const deadlineMs = parseServerInstant(claim.deadline_at);
  const graceMs = parseServerInstant(claim.grace_deadline_at);

  switch (claim.status) {
    case "REVISION_REQUIRED":
      if (claim.machineFailed) {
        return {
          tone: "warning",
          lines: [
            "上次提交未通过机器校验，请按报告修正后重新上传",
            "积分将在新版本通过校验后按提交时间结算",
          ],
        };
      }
      if (claim.reward_lock_status === "INVALIDATED") {
        return {
          tone: "warning",
          lines: [
            "待修改重新提交，原奖励档位已作废",
            "重新提交通过后将按新提交时间结算积分",
          ],
        };
      }
      // §11.3: teacher return preserves the PROVISIONAL lock — prefer the
      // server-locked figure when present.
      const preservedPoints =
        typeof claim.locked_reward_points === "number"
          ? claim.locked_reward_points
          : claim.base_reward_points_snapshot;
      return {
        tone: "warning",
        lines: [
          "老师已退回修改，奖励档位已保留",
          `当前仍可获得 ${preservedPoints} 积分`,
        ],
      };
    case "UNDER_REVIEW":
      return {
        tone: "info",
        lines: [
          typeof claim.locked_reward_points === "number"
            ? `已提交，等待老师审核；预计可获得 ${claim.locked_reward_points} 积分`
            : "已提交，等待老师审核，积分以审核结果为准",
        ],
      };
    case "COMPLETED":
      return {
        tone: "success",
        lines: [
          typeof claim.locked_reward_points === "number"
            ? `任务已完成，已发放 ${claim.locked_reward_points} 积分`
            : "任务已完成，积分已发放",
        ],
      };
    case "ABANDONED":
    case "EXPIRED":
      return {
        tone: "muted",
        lines: ["任务未完成，未获得积分"],
      };
    case "VALIDATING":
      return {
        tone: "info",
        lines: ["正在校验刚提交的文件，请稍候"],
      };
    default:
      // CLAIMED (and any drift status): the §42 deadline-relative copy.
      return {
        tone: "info",
        lines: [claimRewardLine(claim.base_reward_points_snapshot, deadlineMs, graceMs, nowMs)],
      };
  }
}
