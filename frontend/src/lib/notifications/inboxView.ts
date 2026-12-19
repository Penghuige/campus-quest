/**
 * Pure inbox/bell views (spec §25/§28; patterns §3/§4).
 *
 * PRIVACY PIN: a rendered row carries EXACTLY the inbox DTO fields —
 * event type, title, body, read_at, created_at. The wire shape has no
 * provider/delivery/identity data (see api.ts), and this module derives
 * none. The unit tests pin the mapping and the serialized row shape.
 *
 * Event types mirror the FROZEN backend enum `NotificationEventType`
 * (backend `notifications/enums.py`; membership frozen by
 * docs/architecture/interfaces.md — eight V1 values). The wire field is a
 * plain string, and the backend may grow a ninth value before this
 * mirror catches up, so `notificationEventView` degrades unknown values
 * to a generic entry instead of throwing — an unmapped type must never
 * blank a row out of the inbox.
 *
 * Rows render in SERVER order (newest first — the router orders, the
 * view never re-sorts) and the read state is the server's `read_at`
 * verdict only. Per design §9/§12 the type label always renders as text;
 * the tone tint is supplemental, and every mapping pairs a DISTINCT glyph
 * with its label so icon alone stays distinguishable.
 */
import type { NotificationItemDto } from "@/lib/api/notifications";

// --- event-type map (the frozen backend enum, mirrored for the UI) ------------------

/** Semantic tone (design §4) — a tint; the text label is the real signal. */
export type NotificationTone = "info" | "success" | "warning" | "danger";

/**
 * The scan-by-kind grouping (plan-13 T4 / plan-11 P2): the eight frozen
 * event types collapse to the four product categories the ruling names —
 * review result / deadline / redemption / system. Category is a KIND
 * signal (what the message is about), deliberately separate from tone
 * (how it turned out): a rejected redemption keeps the redemption
 * category on a danger tone. Unknown future types join `system`.
 */
export type NotificationCategory = "review" | "deadline" | "redemption" | "system";

export interface NotificationEventView {
  /** Product wording (never the raw enum string; design §9 status badges). */
  label: string;
  /** Distinct glyph per event type (aria-hidden; the label carries meaning). */
  glyph: string;
  tone: NotificationTone;
  /** The category keyline anchor (text label always present beside it). */
  category: NotificationCategory;
}

const EVENT_VIEWS: Readonly<Record<string, NotificationEventView>> = {
  ASSIGNMENT_DEADLINE_24H: {
    label: "截止提醒",
    glyph: "⏰",
    tone: "warning",
    category: "deadline",
  },
  ASSIGNMENT_DEADLINE_4H: {
    label: "截止临近",
    glyph: "⏱",
    tone: "warning",
    category: "deadline",
  },
  REVISION_REQUIRED: {
    label: "待修改",
    glyph: "✏️",
    tone: "warning",
    category: "review",
  },
  SUBMISSION_APPROVED: {
    label: "审核通过",
    glyph: "✅",
    tone: "success",
    category: "review",
  },
  SUBMISSION_VALIDATION_FAILED: {
    label: "校验未通过",
    glyph: "⚠️",
    tone: "danger",
    category: "review",
  },
  REWARD_REDEMPTION_APPROVED: {
    label: "兑换成功",
    glyph: "🎁",
    tone: "success",
    category: "redemption",
  },
  REWARD_REDEMPTION_REJECTED: {
    label: "兑换未通过",
    glyph: "📭",
    tone: "danger",
    category: "redemption",
  },
  ACCOUNT_SECURITY: {
    label: "账号安全",
    glyph: "🔐",
    tone: "info",
    category: "system",
  },
  IE_RECRUITMENT_CONFIRMATION_DUE: {
    label: "招募确认",
    glyph: "📋",
    tone: "info",
    category: "system",
  },
};

/** Degrade an unknown event type to a generic entry (never throws). */
export const UNKNOWN_EVENT_VIEW: NotificationEventView = {
  label: "通知",
  glyph: "🔔",
  tone: "info",
  category: "system",
};

/** The view for one event_type: a known mapping or the generic fallback. */
export function notificationEventView(eventType: string): NotificationEventView {
  return EVENT_VIEWS[eventType] ?? UNKNOWN_EVENT_VIEW;
}

/** Only a whitespace-delimited local route from the known event is navigable. */
export function recruitmentNotificationLink(eventType: string, body: string): string | null {
  if (eventType !== "IE_RECRUITMENT_CONFIRMATION_DUE") return null;
  return /(?:^|\s)(\/profile\/project-drafts\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/recruitments)(?=\s|$)/i.exec(body)?.[1] ?? null;
}


/**
 * Internal validation/status codes occasionally ride notification copy
 * generated from reports; never show raw enum tokens to students.
 */
const NOTIFICATION_CODE_LABELS: Record<string, string> = {
  DUPLICATE_VALUE: "重复值",
  MISSING_REQUIRED_COLUMN: "缺少必需列",
  EXTRA_COLUMN: "多余列",
  TYPE_ERROR: "列类型不匹配",
  NULL_VIOLATION: "必填单元格为空",
  NULL_RATIO_EXCEEDED: "空值比例过高",
  ROW_SHAPE_MISMATCH: "行结构与表头不一致",
  NO_DATA_ROWS: "没有数据行",
  EMPTY_FILE: "文件为空",
  MALFORMED_CSV: "CSV 格式错误",
  MALFORMED_XLSX: "Excel 文件无法解析",
  MALFORMED_SQLITE: "SQLite 文件无法解析",
  FILE_CORRUPT: "文件完整性未通过",
  FILE_TYPE_NOT_ALLOWED: "文件类型不允许",
  VALIDATION_FAILED: "校验未通过",
  VALIDATED: "校验通过",
  UNDER_REVIEW: "待审核",
  REVISION_REQUIRED: "待修改",
  COMPLETED: "已完成",
};

export function humanizeNotificationText(text: string): string {
  return text.replace(/\b[A-Z][A-Z0-9_]{3,}\b/g, (token) => {
    const label = NOTIFICATION_CODE_LABELS[token];
    return label ?? token;
  });
}

// --- filter tabs (patterns §4: the filter rides the URL) ---------------------------

export type InboxFilterKey = "all" | "unread";

export const INBOX_FILTERS: readonly { key: InboxFilterKey; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "unread", label: "未读" },
];

export const DEFAULT_INBOX_FILTER: InboxFilterKey = "all";

/** Parse a ?filter= value with the calm default; garbage cannot 500 a page. */
export function parseInboxFilter(
  value: string | undefined,
  fallback: InboxFilterKey = DEFAULT_INBOX_FILTER,
): InboxFilterKey {
  return value === "unread" || value === "all" ? value : fallback;
}

// --- rows ---------------------------------------------------------------------------

/** EXACTLY the public inbox fields (verbatim copy) + presentation bits. */
export interface InboxItemView {
  id: string;
  eventType: string;
  typeLabel: string;
  glyph: string;
  tone: NotificationTone;
  /** The scan-by-kind anchor (the event's category, verbatim). */
  category: NotificationCategory;
  title: string;
  body: string;
  /** The server's read verdict (read_at !== null). */
  isRead: boolean;
  /** Epoch ms (created_at parsed once, here). */
  createdAtMs: number;
}

/**
 * The display row for one inbox message. This function is the single
 * choke point every rendered row goes through (the leaderboardView
 * precedent); `read_at` itself is NOT copied — `isRead` is the only read
 * signal a row needs, and mark-read replaces rows from the server echo.
 */
export function inboxItemView(
  item: NotificationItemDto,
  parseInstant: (iso: string) => number,
): InboxItemView {
  const event = notificationEventView(item.event_type);
  return {
    id: item.id,
    eventType: item.event_type,
    typeLabel: event.label,
    glyph: event.glyph,
    tone: event.tone,
    category: event.category,
    title: humanizeNotificationText(item.title),
    body: humanizeNotificationText(item.body),
    isRead: item.read_at !== null,
    createdAtMs: parseInstant(item.created_at),
  };
}

/** More pages exist on the server (offset accumulation view). */
export function canLoadMore(loadedCount: number, total: number): boolean {
  return loadedCount < total;
}

// --- unread badge (the bell + the inbox header) -------------------------------------

/**
 * Badge text for an unread count: null hides the badge (zero or unknown);
 * counts beyond two digits collapse to "99+" so the pill never widens
 * the topbar. Tabular-friendly plain digits.
 */
export function unreadBadgeText(count: number): string | null {
  if (count <= 0) {
    return null;
  }
  return count > 99 ? "99+" : String(count);
}

/** Accessible bell label: the destination plus the live unread count. */
export function bellLabel(count: number | null): string {
  return count !== null && count > 0
    ? `未读通知（${count} 条）`
    : "未读通知";
}
