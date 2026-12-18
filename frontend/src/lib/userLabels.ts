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
