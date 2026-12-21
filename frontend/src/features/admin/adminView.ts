/**
 * Pure views for the Admin workspace (Plan 09 Task 10; design-system §8
 * Admin; patterns §3/§6/§14 — the teacherView precedent).
 *
 * Everything here is a pure function of SERVER data — the unit-testable
 * core the admin components render. Client mirrors of server rules are
 * CONVENIENCE ONLY: the backend's `require_admin_actor` guard and its
 * typed envelopes (VALIDATION_ERROR 4xx / CONFLICT 409) stay the single
 * authority; the affordances below just keep obvious mistakes from
 * leaving the browser.
 *
 * The 409/422 contract the brief pins: `CONFLICT` (registered Plan 08
 * T9) means concurrent/state conflict — another admin changed the row,
 * a digest replay failed, a transition is illegal from the observed
 * state; `VALIDATION_ERROR` means the payload itself is wrong. The two
 * take different copy through `describeAdminMutationError`, driven by
 * `error.code` only (never the Chinese message).
 */
import { COPY_NETWORK_FAIL, isApiError } from "@/lib/errors";

import type {
  AdminRewardItemDto,
  AdminUserDto,
  RewardCreateBody,
  RewardUpdateBody,
} from "@/lib/api/admin";
import type { StaffTone } from "./teacherView";

// --- mutation-error mapping (the CONFLICT-vs-validation contract) ------------------------

export interface AdminMutationErrorView {
  message: string;
  requestId: string | null;
  /** True for the typed 409 `CONFLICT` — concurrent/state conflict copy. */
  conflict: boolean;
}

export const ADMIN_NETWORK_ERROR_TEXT = COPY_NETWORK_FAIL;

/**
 * The shared mutation-failure view for every admin dialog: 409 CONFLICT
 * gets the "state changed under you — refresh and retry" line, 4xx
 * validation shows the backend's own message, transport failures show
 * the connectivity line. The request id rides every server refusal.
 */
export function describeAdminMutationError(
  error: unknown,
  fallback: string,
): AdminMutationErrorView {
  if (!isApiError(error)) {
    return { message: ADMIN_NETWORK_ERROR_TEXT, requestId: null, conflict: false };
  }
  if (error.code === "CONFLICT") {
    return {
      message: `${error.message || fallback}（与当前状态冲突：可能已被其他管理员变更或状态已流转，请刷新后重试）`,
      requestId: error.requestId,
      conflict: true,
    };
  }
  return {
    message: error.message || fallback,
    requestId: error.requestId,
    conflict: false,
  };
}

/**
 * The colliding student numbers a whitelist-import 409 carries in
 * `details.student_numbers` (the backend's deterministic sorted list) —
 * empty for any other failure shape.
 */
export function conflictStudentNumbers(error: unknown): string[] {
  if (!isApiError(error) || error.code !== "CONFLICT") {
    return [];
  }
  const details = error.details;
  if (typeof details !== "object" || details === null) {
    return [];
  }
  const numbers = (details as { student_numbers?: unknown }).student_numbers;
  if (!Array.isArray(numbers)) {
    return [];
  }
  return numbers.filter((value): value is string => typeof value === "string");
}

// --- account directory (spec §5.7) ---------------------------------------------------------

export {
  roleLabel,
  userStatusView,
  type UserStatusView,
} from "@/lib/userLabels";

/** The three admin verbs (spec §5.7 transition table, mirrored for affordances). */
export type AccountActionKind = "suspend" | "ban" | "reactivate";

export interface AccountActionView {
  kind: AccountActionKind;
  label: string;
  buttonClass: "btn-secondary" | "btn-danger";
  title: string;
  /** The dialog's consequence copy (design §9: consequences, not jargon). */
  body: (user: AdminUserDto) => string;
  confirmLabel: string;
}

const ACCOUNT_ACTIONS: Record<AccountActionKind, AccountActionView> = {
  suspend: {
    kind: "suspend",
    label: "停用",
    buttonClass: "btn-secondary",
    title: "停用账号",
    body: (user) =>
      `停用后 ${user.nickname}（${user.username}）将无法登录和使用平台功能，可随时重新启用。停用原因必填并记入审计日志。`,
    confirmLabel: "确认停用",
  },
  ban: {
    kind: "ban",
    label: "封禁",
    buttonClass: "btn-danger",
    title: "封禁账号",
    body: (user) =>
      `封禁后 ${user.nickname}（${user.username}）将无法登录；解封需要管理员手动恢复。封禁原因必填并记入审计日志。`,
    confirmLabel: "确认封禁",
  },
  reactivate: {
    kind: "reactivate",
    label: "恢复",
    buttonClass: "btn-secondary",
    title: "恢复账号",
    body: (user) =>
      `恢复后 ${user.nickname}（${user.username}）将回到正常状态并可重新登录（停用与封禁均可恢复）。恢复原因必填并记入审计日志。`,
    confirmLabel: "确认恢复",
  },
};

/**
 * The verbs offered from one status: ACTIVE offers suspend/ban,
 * SUSPENDED/BANNED offer reactivate; PENDING_PHONE has no admin
 * transition in §5.7 (the backend refuses it as the typed 409 either
 * way — this mirror only keeps the dead button off the page).
 */
export function accountActions(status: string): AccountActionView[] {
  switch (status) {
    case "ACTIVE":
      return [ACCOUNT_ACTIONS.suspend, ACCOUNT_ACTIONS.ban];
    case "SUSPENDED":
    case "BANNED":
      return [ACCOUNT_ACTIONS.reactivate];
    default:
      return [];
  }
}

export function accountActionView(kind: AccountActionKind): AccountActionView {
  return ACCOUNT_ACTIONS[kind];
}

/** Blank-after-trim mirror of the transport rule (reason mandatory at §5.7). */
export function adminReasonReady(reason: string): boolean {
  return reason.trim().length > 0;
}

// --- redemption queue (spec §16.1/§16.2) ----------------------------------------------------

export interface RedemptionStatusView {
  label: string;
  tone: StaffTone;
}

const REDEMPTION_STATUS_VIEWS: Record<string, RedemptionStatusView> = {
  REQUESTED: { label: "待审核", tone: "info" },
  UNDER_REVIEW: { label: "审核中", tone: "info" },
  APPROVED: { label: "已批准 · 待发放", tone: "warning" },
  FULFILLED: { label: "已发放", tone: "success" },
  REJECTED: { label: "已拒绝", tone: "danger" },
};

export function redemptionStatusView(status: string): RedemptionStatusView {
  return REDEMPTION_STATUS_VIEWS[status] ?? { label: "待处理", tone: "info" };
}

/** The decision verbs offered from one row status (the queue lists the pending set). */
export type RedemptionActionKind = "approve" | "reject" | "fulfill";

export function redemptionActions(status: string): RedemptionActionKind[] {
  switch (status) {
    case "REQUESTED":
    case "UNDER_REVIEW":
      return ["approve", "reject"];
    case "APPROVED":
      return ["fulfill"];
    default:
      return [];
  }
}

// --- system settings (typed keys; storage forms from backend system/service.py) -------------

export const SETTING_KEY_CURRENT_ACADEMIC_TERM = "CURRENT_ACADEMIC_TERM";
export const SETTING_KEY_EMOJI_WHITELIST = "EMOJI_WHITELIST";
export const SETTING_KEY_ABANDON_DAILY_LIMIT = "ABANDON_DAILY_LIMIT";
export const SETTING_KEY_MANAGEMENT_NETWORK_ENABLED =
  "MANAGEMENT_NETWORK_ENABLED";
export const SETTING_KEY_MANAGEMENT_NETWORK_CIDRS = "MANAGEMENT_NETWORK_CIDRS";

export interface SettingKeyView {
  key: string;
  title: string;
  hint: string;
  /** Section the card renders under (grouped settings, one save per card). */
  group: string;
  /** Contextual save button label (never a wall of identical 保存修改). */
  saveLabel: string;
}

/** Ordered setting sections (design-system §8 Admin: grouped operational scanability). */
export const SETTING_GROUPS: readonly { id: string; title: string }[] = [
  { id: "academic", title: "学业周期" },
  { id: "points", title: "积分与任务" },
  { id: "content", title: "内容与互动" },
  { id: "security", title: "安全管理" },
];

/** The five registered keys, registry order (the GET /admin/settings order). */
export const SETTING_KEY_VIEWS: readonly SettingKeyView[] = [
  {
    key: SETTING_KEY_CURRENT_ACADEMIC_TERM,
    title: "当前学期",
    hint: "兑换记录创建时会快照该学期；已创建的兑换保持原学期不变。",
    group: "学业周期",
    saveLabel: "保存学期设置",
  },
  {
    key: SETTING_KEY_EMOJI_WHITELIST,
    title: "表情白名单",
    hint: "每行一个表情（1-8 个码点）；清空表示禁用全部表情。",
    group: "内容与互动",
    saveLabel: "保存表情设置",
  },
  {
    key: SETTING_KEY_ABANDON_DAILY_LIMIT,
    title: "每日放弃上限",
    hint: "每个自然日最多可放弃的领取数；0 表示禁止放弃。",
    group: "积分与任务",
    saveLabel: "保存放弃上限",
  },
  {
    key: SETTING_KEY_MANAGEMENT_NETWORK_ENABLED,
    title: "管理网络限制",
    hint: "开启后，管理端操作只允许来自下方 CIDR 列表内的地址。",
    group: "安全管理",
    saveLabel: "保存网络限制",
  },
  {
    key: SETTING_KEY_MANAGEMENT_NETWORK_CIDRS,
    title: "管理网络 CIDR 列表",
    hint: "每行一个 CIDR（如 10.0.0.0/8）；限制开启时列表不能为空。",
    group: "安全管理",
    saveLabel: "保存网络白名单",
  },
];

/** "未设置" copy for a no-row value (the deployment seed decides — G7). */
export const SETTING_UNSET_TEXT = "未设置（使用部署默认值）";

/**
 * EMOJI_WHITELIST stored form -> the emoji list. Stored values are the
 * backend's canonical JSON array; anything else is registry drift and
 * degrades to an empty list (the edit form is still usable — the PUT
 * replaces the value wholesale).
 */
export function parseEmojiSettingValue(value: string | null): string[] {
  if (value === null) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

/** ABANDON_DAILY_LIMIT stored form (decimal text) -> the number, else null. */
export function parseAbandonLimitValue(value: string | null): number | null {
  if (value === null) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

/** MANAGEMENT_NETWORK_ENABLED stored form ("true"/"false") -> the flag, else null. */
export function parseNetworkEnabledValue(value: string | null): boolean | null {
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  return null;
}

/** MANAGEMENT_NETWORK_CIDRS stored form (comma-separated canonical) -> the list. */
export function parseCidrsSettingValue(value: string | null): string[] {
  if (value === null) {
    return [];
  }
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/** One setting's human value line for the read-only card. */
export function settingValueText(key: string, value: string | null): string {
  if (value === null) {
    return SETTING_UNSET_TEXT;
  }
  switch (key) {
    case SETTING_KEY_EMOJI_WHITELIST: {
      const emojis = parseEmojiSettingValue(value);
      return emojis.length > 0 ? emojis.join(" ") : "（空列表：全部表情禁用）";
    }
    case SETTING_KEY_MANAGEMENT_NETWORK_ENABLED:
      return parseNetworkEnabledValue(value) === true ? "已开启" : "已关闭";
    case SETTING_KEY_MANAGEMENT_NETWORK_CIDRS: {
      const cidrs = parseCidrsSettingValue(value);
      return cidrs.length > 0 ? cidrs.join("，") : "（空列表）";
    }
    default:
      return value;
  }
}

/** Version line for the read-only card ("当前版本 v3 · 更新于 9月20日 14:05" 的数据部分). */
export function settingVersionText(
  version: number | null,
  updatedAt: string | null,
  formatInstant: (iso: string) => string,
): string {
  const versionPart = version === null ? "尚未写入" : `版本 v${version}`;
  if (updatedAt === null) {
    return versionPart;
  }
  return `${versionPart} · 更新于 ${formatInstant(updatedAt)}`;
}

/** The old -> new diff line the settings confirm dialog shows before a PUT. */
export function settingDiffText(
  currentValue: string | null,
  newValue: string,
): string {
  const from =
    currentValue === null ? SETTING_UNSET_TEXT : `“${currentValue}”`;
  return `${from} → “${newValue}”`;
}

// --- notification templates -----------------------------------------------------------------

export const TEMPLATE_EVENT_TYPE_OPTIONS: readonly {
  value: string;
  label: string;
}[] = [
  { value: "ASSIGNMENT_DEADLINE_24H", label: "任务截止前 24 小时" },
  { value: "ASSIGNMENT_DEADLINE_4H", label: "任务截止前 4 小时" },
  { value: "REVISION_REQUIRED", label: "提交被退回修改" },
  { value: "SUBMISSION_APPROVED", label: "提交审核通过" },
  { value: "SUBMISSION_VALIDATION_FAILED", label: "提交机器校验失败" },
  { value: "REWARD_REDEMPTION_APPROVED", label: "兑换已批准" },
  { value: "REWARD_REDEMPTION_REJECTED", label: "兑换被拒绝" },
  { value: "ACCOUNT_SECURITY", label: "账号安全" },
];

export const TEMPLATE_CHANNEL_OPTIONS: readonly {
  value: string;
  label: string;
}[] = [
  { value: "SMS", label: "短信" },
  { value: "EMAIL", label: "邮件" },
  { value: "IN_APP", label: "站内" },
];

// --- reward catalogue form ------------------------------------------------------------------

export interface RewardFormValues {
  name: string;
  pointCost: string;
  description: string;
  stock: string;
  perUserTermLimit: string;
  /** `datetime-local` values; interpreted in the browser zone (patterns §14). */
  availableFromLocal: string;
  availableUntilLocal: string;
  requiresManualReview: boolean;
  fulfillmentInstructions: string;
  reason: string;
}

export const EMPTY_REWARD_FORM: RewardFormValues = {
  name: "",
  pointCost: "",
  description: "",
  stock: "",
  perUserTermLimit: "",
  availableFromLocal: "",
  availableUntilLocal: "",
  requiresManualReview: false,
  fulfillmentInstructions: "",
  reason: "",
};

/** Field set shared by the admin catalogue rows (GET /admin/rewards carries every field). */
export type RewardEditSource = Pick<
  AdminRewardItemDto,
  | "id"
  | "name"
  | "point_cost"
  | "description"
  | "stock"
  | "per_user_term_limit"
  | "available_from"
  | "available_until"
  | "requires_manual_review"
  | "fulfillment_instructions"
>;

/**
 * Prefill from an admin catalogue row. Since the admin listing carries
 * the full row (review flag + fulfillment instructions included), edit
 * can prefill and diff every managed field.
 */
export function rewardFormFromCatalogue(
  row: RewardEditSource,
  toLocalValue: (ms: number) => string,
): RewardFormValues {
  return {
    ...EMPTY_REWARD_FORM,
    name: row.name,
    pointCost: String(row.point_cost),
    description: row.description ?? "",
    stock: row.stock === null ? "" : String(row.stock),
    perUserTermLimit:
      row.per_user_term_limit === null ? "" : String(row.per_user_term_limit),
    availableFromLocal:
      row.available_from === null ? "" : toLocalValue(Date.parse(row.available_from)),
    availableUntilLocal:
      row.available_until === null ? "" : toLocalValue(Date.parse(row.available_until)),
    requiresManualReview: row.requires_manual_review,
    fulfillmentInstructions: row.fulfillment_instructions ?? "",
  };
}

export type RewardFormField =
  | "name"
  | "pointCost"
  | "stock"
  | "perUserTermLimit"
  | "window";

export type RewardFormErrors = Partial<Record<RewardFormField, string>>;

function parseIntOrNaN(value: string): number {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return Number.NaN;
  }
  return Number.parseInt(trimmed, 10);
}

/** Light client band checks (server VALIDATION_ERROR stays the verdict). */
export function validateRewardForm(values: RewardFormValues): RewardFormErrors {
  const errors: RewardFormErrors = {};
  if (values.name.trim().length === 0) {
    errors.name = "请填写奖励名称";
  }
  const cost = parseIntOrNaN(values.pointCost);
  if (Number.isNaN(cost) || cost <= 0) {
    errors.pointCost = "兑换积分必须大于 0";
  }
  if (values.stock.trim().length > 0 && Number.isNaN(parseIntOrNaN(values.stock))) {
    errors.stock = "库存必须是不小于 0 的整数";
  }
  if (
    values.perUserTermLimit.trim().length > 0 &&
    Number.isNaN(parseIntOrNaN(values.perUserTermLimit))
  ) {
    errors.perUserTermLimit = "学期限购必须是不小于 0 的整数";
  }
  const from = values.availableFromLocal.trim();
  const until = values.availableUntilLocal.trim();
  if (from.length > 0 && Number.isNaN(new Date(from).getTime())) {
    errors.window = "可用时间起点格式不正确";
  } else if (until.length > 0 && Number.isNaN(new Date(until).getTime())) {
    errors.window = "可用时间终点格式不正确";
  } else if (
    from.length > 0 &&
    until.length > 0 &&
    new Date(from).getTime() >= new Date(until).getTime()
  ) {
    errors.window = "可用时间起点必须早于终点";
  }
  return errors;
}

/**
 * The create body: every managed field present (create has no diff
 * semantics — it writes the whole row). datetimes go out as ISO
 * instants (timezone-aware, the backend's G14 transport rule).
 */
export function rewardFormToCreateBody(
  values: RewardFormValues,
): { ok: boolean; errors: RewardFormErrors; body?: RewardCreateBody } {
  const errors = validateRewardForm(values);
  // The reason is dialog-mandatory (the audited-create copy); callers
  // gate the submit button on the same blank-after-trim mirror.
  if (Object.keys(errors).length > 0 || !adminReasonReady(values.reason)) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    errors: {},
    body: {
      name: values.name.trim(),
      point_cost: parseIntOrNaN(values.pointCost),
      description: values.description.trim().length > 0 ? values.description.trim() : null,
      stock: values.stock.trim().length > 0 ? parseIntOrNaN(values.stock) : null,
      per_user_term_limit:
        values.perUserTermLimit.trim().length > 0
          ? parseIntOrNaN(values.perUserTermLimit)
          : null,
      available_from:
        values.availableFromLocal.trim().length > 0
          ? new Date(values.availableFromLocal).toISOString()
          : null,
      available_until:
        values.availableUntilLocal.trim().length > 0
          ? new Date(values.availableUntilLocal).toISOString()
          : null,
      requires_manual_review: values.requiresManualReview,
      fulfillment_instructions:
        values.fulfillmentInstructions.trim().length > 0
          ? values.fulfillmentInstructions.trim()
          : null,
      reason: values.reason.trim(),
    },
  };
}

/**
 * The DIFF-ONLY update body (the backend's presence semantics: absent =
 * unchanged, explicit null clears a nullable bound). An empty input for
 * a bound the row HELD means "clear it"; for a bound the row never had,
 * empty stays absent. name/point_cost always ride (non-nullable).
 * The admin listing carries requires_manual_review and
 * fulfillment_instructions too, so both are prefilled and diffed —
 * unchanged values stay absent like every other field.
 */
export function rewardFormToUpdateBody(
  values: RewardFormValues,
  row: RewardEditSource,
): { ok: boolean; errors: RewardFormErrors; body?: RewardUpdateBody } {
  const errors = validateRewardForm(values);
  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  const body: RewardUpdateBody = {};
  if (values.name.trim() !== row.name) {
    body.name = values.name.trim();
  }
  const cost = parseIntOrNaN(values.pointCost);
  if (cost !== row.point_cost) {
    body.point_cost = cost;
  }
  const description = values.description.trim();
  if (description !== (row.description ?? "")) {
    body.description = description.length > 0 ? description : null;
  }
  if (values.stock.trim().length === 0) {
    if (row.stock !== null) {
      body.stock = null;
    }
  } else {
    const stock = parseIntOrNaN(values.stock);
    if (stock !== row.stock) {
      body.stock = stock;
    }
  }
  if (values.perUserTermLimit.trim().length === 0) {
    if (row.per_user_term_limit !== null) {
      body.per_user_term_limit = null;
    }
  } else {
    const limit = parseIntOrNaN(values.perUserTermLimit);
    if (limit !== row.per_user_term_limit) {
      body.per_user_term_limit = limit;
    }
  }
  const fromMs =
    values.availableFromLocal.trim().length > 0
      ? new Date(values.availableFromLocal).getTime()
      : null;
  if (fromMs === null) {
    if (row.available_from !== null) {
      body.available_from = null;
    }
  } else if (row.available_from === null || fromMs !== Date.parse(row.available_from)) {
    body.available_from = new Date(fromMs).toISOString();
  }
  const untilMs =
    values.availableUntilLocal.trim().length > 0
      ? new Date(values.availableUntilLocal).getTime()
      : null;
  if (untilMs === null) {
    if (row.available_until !== null) {
      body.available_until = null;
    }
  } else if (row.available_until === null || untilMs !== Date.parse(row.available_until)) {
    body.available_until = new Date(untilMs).toISOString();
  }
  if (values.requiresManualReview !== row.requires_manual_review) {
    body.requires_manual_review = values.requiresManualReview;
  }
  const instructions = values.fulfillmentInstructions.trim();
  if (instructions !== (row.fulfillment_instructions ?? "")) {
    body.fulfillment_instructions =
      instructions.length > 0 ? instructions : null;
  }
  if (!adminReasonReady(values.reason)) {
    return { ok: false, errors };
  }
  body.reason = values.reason.trim();
  return { ok: true, errors: {}, body };
}

// --- audit log presentation (operator-friendly labels over the raw action) --------------------

/** Well-known audit action -> friendly Chinese label. Unknown actions degrade to the raw code. */
const AUDIT_ACTION_LABELS: Record<string, string> = {
  USER_SUSPENDED: "停用账号",
  AUDIT_USER_SUSPENDED: "停用账号",
  USER_BANNED: "封禁账号",
  AUDIT_USER_BANNED: "封禁账号",
  USER_REACTIVATED: "恢复账号",
  AUDIT_USER_REACTIVATED: "恢复账号",
  USER_APPROVED: "通过注册",
  AUDIT_USER_APPROVED: "通过注册",
  USER_REJECTED: "拒绝注册",
  AUDIT_USER_REJECTED: "拒绝注册",
  ROLE_CHANGED: "调整角色",
  ADMIN_PASSWORD_RESET_ISSUED: "签发重置密码链接",
  ADMIN_PASSWORD_RESET_CONSUMED: "使用重置密码链接",
  ADMIN_SESSIONS_REVOKED: "撤销全部会话",
  ADMIN_POINTS_ADJUSTED: "调整积分",
  AUDIT_ADMIN_POINTS_ADJUSTED: "调整积分",
  ADMIN_USERS_LIST_READ: "查看用户列表",
  ADMIN_USER_PANORAMA_READ: "查看用户全景",
  ADMIN_USER_SESSIONS_READ: "查看会话状态",
  AUDIT_LOGS_READ: "查看审计日志",
  SYSTEM_SETTING_UPDATED: "修改系统设置",
  NOTIFICATION_TEMPLATE_UPSERTED: "保存通知模板",
  AUDIT_NOTIFICATION_TEMPLATE_UPSERTED: "保存通知模板",
  NOTIFICATION_TEMPLATE_TOGGLED: "启停通知模板",
  AUDIT_NOTIFICATION_TEMPLATE_TOGGLED: "启停通知模板",
  REWARD_ITEM_CREATED: "新建奖励",
  AUDIT_REWARD_ITEM_CREATED: "新建奖励",
  REWARD_ITEM_UPDATED: "修改奖励",
  AUDIT_REWARD_ITEM_UPDATED: "修改奖励",
  REWARD_ITEM_DISABLED: "下架奖励",
  AUDIT_REWARD_ITEM_DISABLED: "下架奖励",
  REWARD_REVIEW_GRANTED: "授予兑换审阅权限",
  AUDIT_REWARD_REVIEW_GRANTED: "授予兑换审阅权限",
  REWARD_REVIEW_REVOKED: "撤销兑换审阅权限",
  AUDIT_REWARD_REVIEW_REVOKED: "撤销兑换审阅权限",
  REDEMPTION_APPROVE: "通过兑换",
  REDEMPTION_REJECT: "拒绝兑换",
  REDEMPTION_FULFILL: "标记兑换已发放",
  TASK_PUBLISHED: "发布任务",
  TASK_PAUSED: "暂停任务",
  TASK_RESUMED: "恢复任务",
  TASK_CLOSED: "关闭任务",
  TASK_ARCHIVED: "归档任务",
  TASK_ASSIGNMENTS_IMPORTED: "导入任务单元",
  TASK_COLLABORATOR_ADDED: "添加任务协作者",
  TASK_COLLABORATOR_REMOVED: "移除任务协作者",
  SUBMISSION_APPROVED: "通过提交",
  AUDIT_ACTION_SUBMISSION_APPROVED: "通过提交",
  SUBMISSION_REVISION_REQUIRED: "退回修改",
  AUDIT_ACTION_SUBMISSION_REVISION_REQUIRED: "退回修改",
  REWARD_LOCK_INVALIDATED: "判无效并取消奖励锁定",
  AUDIT_ACTION_REWARD_LOCK_INVALIDATED: "判无效并取消奖励锁定",
  COMMENT_IDENTITY_REVEALED: "揭示匿名身份",
  COMMENT_MODERATE_DELETED: "删除评论",
  COMMENT_MODERATION_DELETED: "删除评论",
  AUDIT_ACTION_COMMENT_MODERATE_DELETED: "删除评论",
  COMMENT_ADMIN_HARD_HIDDEN: "强制隐藏评论",
  AUDIT_ACTION_COMMENT_ADMIN_HARD_HIDDEN: "强制隐藏评论",
  REPORT_HANDLED: "处理举报",
  REPORT_DISMISSED: "驳回举报",
  STAFF_INVITATION_CREATED: "创建员工邀请",
  STAFF_INVITATION_RESENT: "重发员工邀请",
  STAFF_INVITATION_REVOKED: "撤销员工邀请",
  STAFF_INVITATION_ACCEPTED: "接受员工邀请",
  PLATFORM_CREATED: "新增平台",
  PLATFORM_UPDATED: "修改平台",
  AUDIT_STATE_REPAIR_RELEASED_ASSIGNMENT: "释放占用任务单元",
  AUDIT_STATE_REPAIR_FAILED_DELIVERY: "强制失败通知投递",
  IE_OPERATIONS_GRANT_CHANGED: "变更双创运营授权",
  IE_OPERATIONS_GRANT_READ: "查看双创运营授权",
  IE_OWNER_QUALIFICATION_APPLY: "提交负责人资格申请",
  IE_OWNER_QUALIFICATION_APPROVE: "通过负责人资格申请",
  IE_OWNER_QUALIFICATION_QUEUE: "查看负责人资格队列",
  IE_OWNER_QUALIFICATION_REVEAL: "揭示负责人申请身份",
  IE_MENTOR_APPLICATION_SUBMIT: "提交导师认定申请",
  IE_MENTOR_APPLICATION_APPROVE: "通过导师认定",
  IE_MENTOR_APPLICATION_REJECT: "驳回导师认定",
  IE_MENTOR_APPLICATION_QUEUE: "查看导师认定队列",
  IE_MENTOR_APPLICATION_REVEAL: "揭示导师申请身份",
  IE_MENTOR_PROFILE_SAVE: "保存导师档案",
  IE_OWNER_PROFILE_SAVE: "保存负责人档案",
  IE_OWNER_PROFILE_READ: "查看负责人档案",
};

/** Friendly Chinese operation name for an audit action (falls back to the raw code). */
export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action;
}

/** Read-only audit noise predicate: actions ending `_READ` are list/detail reads. */
export function isReadOnlyAuditAction(action: string): boolean {
  return action.endsWith("_READ");
}

const AUDIT_TARGET_TYPE_LABELS: Record<string, string> = {
  user: "用户",
  USER: "用户",
  task: "任务",
  assignment: "任务单元",
  delivery: "通知投递",
  system_setting: "系统设置",
  reward_item: "奖励",
  redemption: "兑换",
  notification_template: "通知模板",
  audit_log: "审计日志",
  platform: "平台",
  staff_invitation: "员工邀请",
  comment: "评论",
  ie_project_draft: "双创项目",
  ie_mentor_application: "导师认定",
  ie_mentor_profile: "导师档案",
  ie_owner_profile: "负责人档案",
  ie_owner_qualification: "负责人资格",
  ie_operations_grant: "双创运营授权",
  ie_recruitment: "招聘信息",
  ie_talent: "人才",
  ie_talent_tag_suggestion: "人才标签建议",
  ie_review_case: "双创评审",
  ie_achievement_workflow: "成果认定",
  ie_achievement_evidence: "成果材料",
};

/** Friendly Chinese target-type label; unknown values degrade to the raw type. */
export function auditTargetTypeLabel(targetType: string): string {
  return AUDIT_TARGET_TYPE_LABELS[targetType] ?? targetType;
}

const UUID_SHAPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only valid UUIDs are linkable; malformed legacy ids stay plain text. */
export function isUuidShape(value: string): boolean {
  return UUID_SHAPE.test(value);
}

/**
 * The safe internal jump for a target reference: only user targets with a
 * valid UUID jump to the account detail page; everything else stays text.
 */
export function auditTargetHref(
  targetType: string,
  targetId: string,
): string | null {
  if (!isUuidShape(targetId)) {
    return null;
  }
  if (targetType === "user" || targetType === "USER") {
    return `/admin/users/${encodeURIComponent(targetId)}`;
  }
  return null;
}

// --- misc copy ------------------------------------------------------------------------------

/** Window facts line for a catalogue row ("9月1日 08:00 – 9月30日 22:00 / 长期有效"). */
export function rewardWindowText(
  row: { available_from: string | null; available_until: string | null },
  formatInstant: (iso: string) => string,
): string {
  const from = row.available_from === null ? null : formatInstant(row.available_from);
  const until = row.available_until === null ? null : formatInstant(row.available_until);
  if (from === null && until === null) {
    return "长期有效";
  }
  if (until === null) {
    return `${from} 起长期有效`;
  }
  if (from === null) {
    return `截至 ${until}`;
  }
  return `${from} – ${until}`;
}
