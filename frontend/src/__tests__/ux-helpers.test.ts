import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  formatDurationMinutes,
  formatDurationShort,
  formatRelativeWindowMinutes,
} from "../lib/duration";
import { claimActionLabel, claimStatusView } from "../lib/tasks/display";
import { humanizeNotificationText } from "../lib/notifications/inboxView";

describe("duration helpers", () => {
  it("formats common task windows without raw minute counts", () => {
    assert.equal(formatDurationMinutes(10080), "7 天");
    assert.equal(formatDurationMinutes(4320), "3 天");
    assert.equal(formatDurationMinutes(90), "1 小时 30 分钟");
    assert.equal(formatDurationMinutes(45), "45 分钟");
    assert.equal(formatDurationShort(10080), "7 天");
    assert.equal(formatDurationShort(4320), "3 天");
    assert.equal(formatDurationShort(150), "2.5 小时");
    assert.equal(formatRelativeWindowMinutes(10080), "7 天内");
  });

  it("returns a dash for missing or non-positive values", () => {
    assert.equal(formatDurationMinutes(null), "—");
    assert.equal(formatDurationMinutes(0), "—");
    assert.equal(formatDurationShort(undefined), "—");
  });
});

describe("claim action labels", () => {
  it("does not tell an UNDER_REVIEW student to keep submitting", () => {
    assert.equal(claimStatusView("UNDER_REVIEW").label, "待审核");
    assert.equal(claimActionLabel("UNDER_REVIEW"), "查看进度");
    assert.equal(claimActionLabel("VALIDATING"), "查看进度");
  });

  it("keeps submit/revision/history wording aligned across states", () => {
    assert.equal(claimStatusView("REVISION_REQUIRED").label, "待修改");
    assert.equal(claimActionLabel("CLAIMED"), "继续提交");
    assert.equal(claimActionLabel("REVISION_REQUIRED"), "去修改提交");
    assert.equal(claimActionLabel("COMPLETED"), "查看详情");
    assert.equal(claimActionLabel("ABANDONED"), "查看详情");
  });
});

describe("notification text humanization", () => {
  it("replaces raw validation codes with product wording", () => {
    assert.equal(
      humanizeNotificationText("检测到 2 条重复的 url 记录（DUPLICATE_VALUE），请修正。"),
      "检测到 2 条重复的 url 记录（重复值），请修正。",
    );
    assert.equal(humanizeNotificationText("普通提醒"), "普通提醒");
  });
});
import { partitionClaimsHistory } from "../lib/tasks/history";

describe("claims history partition", () => {
  const base = {
    task_id: "t",
    task_title: "任务",
    platform: "小红书",
    keyword: "图书馆",
    claimed_at: "2026-09-20T08:00:00Z",
    deadline_at: "2026-09-21T08:00:00Z",
    grace_deadline_at: "2026-09-22T08:00:00Z",
    base_reward_points_snapshot: 100,
    latest_submission_id: null,
    allowed_file_types: ["CSV"],
    revision_deadline_at: null,
    reward_lock_status: "NONE",
    reward_tier_locked: null,
    locked_reward_points: null,
    terminal_at: null,
  };
  const row = (id: string, status: string, deadline = base.deadline_at) => ({
    ...base,
    claim_id: id,
    task_id: `task-${id}`,
    status,
    deadline_at: deadline,
  });

  it("puts revisions first, then earliest deadline, then terminal history", () => {
    const { open, history } = partitionClaimsHistory([
      row("done", "COMPLETED"),
      row("late", "CLAIMED", "2026-09-30T08:00:00Z"),
      row("revision", "REVISION_REQUIRED", "2026-09-29T08:00:00Z"),
      row("early", "UNDER_REVIEW", "2026-09-22T08:00:00Z"),
      row("abandoned", "ABANDONED"),
    ]);
    assert.deepEqual(
      open.map((claim) => claim.claim_id),
      ["revision", "early", "late"],
    );
    assert.deepEqual(
      history.map((claim) => claim.claim_id),
      ["done", "abandoned"],
    );
  });
});
