/**
 * Shared user role/status wording for account-facing surfaces (admin,
 * innovation operations grants). Pure mappings; unknown values degrade
 * instead of throwing so drifted enum values never blank a row.
 */
export type LabelTone = "info" | "success" | "warning" | "muted" | "danger";

export interface UserStatusView {
  label: string;
  tone: LabelTone;
}

const USER_STATUS_VIEWS: Record<string, UserStatusView> = {
  PENDING_PHONE: { label: "待验证", tone: "muted" },
  ACTIVE: { label: "正常", tone: "success" },
  SUSPENDED: { label: "已停用", tone: "warning" },
  BANNED: { label: "已封禁", tone: "danger" },
  // Registration approvals are disabled (new registrations activate
  // immediately): rows still carrying the old queue status render as an
  // explicit legacy state, never a stale "pending approval" promise.
  PENDING_APPROVAL: { label: "待审核（历史状态）", tone: "warning" },
};

/** Status wording + tone; unknown values (drift) degrade, never throw. */
export function userStatusView(status: string): UserStatusView {
  return USER_STATUS_VIEWS[status] ?? { label: "未知状态", tone: "muted" };
}

const ROLE_LABELS: Record<string, string> = {
  STUDENT: "学生",
  TEACHER: "教师",
  ADMIN: "管理员",
};

export function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}


const VALIDATION_STATUS_VIEWS: Record<string, UserStatusView> = {
  UPLOADED: { label: "已上传", tone: "muted" },
  VALIDATING: { label: "校验中", tone: "info" },
  VALIDATED: { label: "校验通过", tone: "success" },
  VALIDATION_FAILED: { label: "校验未通过", tone: "danger" },
};

/** Machine-validation wording for admin detail rows (never raw enum). */
export function validationStatusView(status: string): UserStatusView {
  return VALIDATION_STATUS_VIEWS[status] ?? { label: "未知状态", tone: "muted" };
}

const SUBMISSION_REVIEW_STATUS_VIEWS: Record<string, UserStatusView> = {
  PENDING_REVIEW: { label: "待审核", tone: "info" },
  UNDER_REVIEW: { label: "审核中", tone: "info" },
  APPROVED: { label: "已通过", tone: "success" },
  REVISION_REQUIRED: { label: "待修改", tone: "warning" },
};

/** Human-review wording for admin detail rows (never raw enum). */
export function submissionReviewStatusView(status: string): UserStatusView {
  return SUBMISSION_REVIEW_STATUS_VIEWS[status] ?? { label: "未知状态", tone: "muted" };
}
