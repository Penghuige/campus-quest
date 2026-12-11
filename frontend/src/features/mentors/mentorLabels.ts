/**
 * 导师库展示文案（owner 2026-12-06）。
 *
 * The directory is backend-backed (`/api/v1/ie/mentors`); this module only
 * holds the Chinese labels shared by the card grid, the preview rail and the
 * standalone detail page. Never put real teacher contact details here.
 */

import type { MentorGuidanceState, MentorWorkMode } from "./mentorApi";

export type { MentorGuidanceState, MentorWorkMode };

export const MENTOR_STATES: Record<MentorGuidanceState, string> = {
  OPEN_FOR_MENTORING: "接受指导申请",
  LIMITED: "名额有限，请先联系",
  NOT_ACCEPTING: "暂不接受新申请",
};

/** Compact badges for the three-column card grid — the detail keeps the full sentence. */
export const MENTOR_STATE_SHORT: Record<MentorGuidanceState, string> = {
  OPEN_FOR_MENTORING: "接受申请",
  LIMITED: "名额有限",
  NOT_ACCEPTING: "暂不接收",
};

export const MENTOR_WORK_MODES: Record<MentorWorkMode, string> = {
  ONLINE: "线上",
  OFFLINE: "线下",
  EITHER: "线上或线下均可",
};

export const MENTOR_TITLES = ["教授", "副教授", "讲师", "其他"] as const;

export type MentorTitle = (typeof MENTOR_TITLES)[number];
