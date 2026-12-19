/**
 * Task 9 (Plan 09): pure teacher-view pins — the lifecycle confirmation
 * model, the create-form band mirrors, the §7.1 import preview view, the
 * review-queue copy, and the moderation privacy choke point.
 *
 * The binding constraints under test:
 * - lifecycle actions: which verbs render per status, and that
 *   publish/close/archive REQUIRE an explicit confirmation with
 *   consequence copy (design §9/§10);
 * - import preview: row-level vs file-level errors, counts text, and
 *   confirm GATING (valid rows > 0 AND a live token — an expired preview
 *   can never confirm);
 * - invalidate warning: the prominent 判无效 warning names the cancelled
 *   lock and the non-deletable audit trail;
 * - moderation rows: Object.keys of the view are EXACTLY the display
 *   fields — no student number/phone/email/login identifier can exist
 *   (the privacy pin).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { ApiError } from "../lib/errors";
import type {
  ImportPreviewDto,
  ModerationCommentDto,
  TeacherTaskDto,
} from "../features/admin/teacherApi";
import type { TaskFormValues } from "../features/admin/teacherView";
import {
  capRowErrors,
  COLLABORATOR_PERMISSIONS,
  daysToMinutesInput,
  defaultSchemaFor,
  describeEditError,
  describeTaskMutationError,
  minutesToDaysInput,
  envelopeFields,
  EMPTY_TASK_FORM,
  fileFactsText,
  frozenFieldText,
  importPreviewView,
  INVALIDATE_WARNING_TEXT,
  lifecycleActions,
  lockedTierText,
  moderationRowView,
  parseSubmissionSchema,
  publishBlockedReason,
  PUBLISH_UNITS_REQUIRED_HINT,
  shouldAutoFillSchema,
  permissionLabels,
  reportStatusView,
  reviewQueueStatusBadges,
  reviewStatusView,
  reviewTextReady,
  rewardLockView,
  submissionSchemaSummary,
  taskEditable,
  taskFormFromTask,
  taskFormToBody,
  taskFormToUpdateBody,
  toDatetimeLocalValue,
  taskStatusView,
  validateTaskForm,
  versionText,
} from "../features/admin/teacherView";

const NOW = Date.parse("2026-09-20T12:00:00Z");

function form(
  overrides: Partial<typeof EMPTY_TASK_FORM> = {},
): typeof EMPTY_TASK_FORM {
  return { ...EMPTY_TASK_FORM, ...overrides };
}

/** A create-ready FIXED form (baseline for the band tests). The
 * 2026-10-23 simplification made target_count a required create field
 * and the deadline RELATIVE-by-default — the baseline pins both. */
function readyForm() {
  return form({
    title: "图书馆书影采集",
    description: "拍摄图书馆藏书",
    baseRewardPoints: "160",
    deadlineMode: "FIXED",
    fixedDeadlineLocal: "2026-10-30T18:00",
    fileTypes: ["CSV"],
    targetCount: "40",
  });
}

/** A schema-less FIXED DRAFT — exactly what the create dialog can produce. */
function draftTask(overrides: Partial<TeacherTaskDto> = {}): TeacherTaskDto {
  return {
    id: "t1",
    title: "图书馆书影采集",
    description: "拍摄图书馆藏书",
    task_type: "DATA_CRAWL",
    rarity: "NORMAL",
    base_reward_points: 160,
    status: "DRAFT",
    deadline_mode: "FIXED",
    fixed_deadline_at: "2026-10-30T10:00:00.000Z",
    duration_minutes: null,
    claim_cutoff_minutes: 240,
    grace_period_minutes: 1440,
    submission_schema: null,
    submission_schema_version: null,
    allowed_file_types: ["CSV"],
    max_file_size_bytes: 50 * 1024 * 1024,
    notify_24h: true,
    notify_4h: true,
    notification_channels: ["SMS", "EMAIL", "IN_APP"],
    published_at: null,
    closed_at: null,
    created_at: "2026-09-20T12:00:00Z",
    ...overrides,
  } as TeacherTaskDto;
}

describe("task edit surface (spec §6.2 V1 edit rule)", () => {
  test("taskEditable: DRAFT/PUBLISHED/PAUSED yes; CLOSED/ARCHIVED never", () => {
    assert.equal(taskEditable("DRAFT"), true);
    assert.equal(taskEditable("PUBLISHED"), true);
    assert.equal(taskEditable("PAUSED"), true);
    assert.equal(taskEditable("CLOSED"), false);
    assert.equal(taskEditable("ARCHIVED"), false);
  });

  test("taskFormFromTask round-trips the editable values (ISO -> datetime-local)", () => {
    const values = taskFormFromTask(draftTask());
    assert.equal(values.title, "图书馆书影采集");
    assert.equal(values.baseRewardPoints, "160");
    assert.equal(values.deadlineMode, "FIXED");
    // Zone-independent symmetry: the datetime-local value is LOCAL wall
    // time (the input's semantics), so re-parsing it yields the task's
    // UTC instant on ANY host timezone — no phantom deadline diff.
    assert.equal(
      new Date(values.fixedDeadlineLocal).getTime(),
      Date.parse("2026-10-30T10:00:00.000Z"),
    );
    assert.equal(
      toDatetimeLocalValue(Date.parse("2026-10-30T10:00:00.000Z")),
      values.fixedDeadlineLocal,
    );
    assert.equal(values.maxFileSizeMb, "50");
    assert.deepEqual(values.fileTypes, ["CSV"]);
    assert.equal(values.submissionSchema, "");
    assert.equal(values.submissionSchemaVersion, "");
  });

  test("DRAFT: changed fields ride the PATCH; unchanged fields stay home", () => {
    const values = {
      ...taskFormFromTask(draftTask()),
      submissionSchema: '{"columns":["platform","keyword"]}',
      submissionSchemaVersion: "1",
    };
    const result = taskFormToUpdateBody(values, draftTask(), NOW);
    assert.equal(result.ok, true);
    assert.deepEqual(result.errors, {});
    // ONLY the two schema fields changed -> only they ride the body.
    assert.deepEqual(result.body, {
      submission_schema: { columns: ["platform", "keyword"] },
      submission_schema_version: 1,
    });
  });

  test("DRAFT: no diff -> empty body (the dialog closes without a request)", () => {
    const result = taskFormToUpdateBody(taskFormFromTask(draftTask()), draftTask(), NOW);
    assert.equal(result.ok, true);
    assert.deepEqual(result.body, {});
  });

  test("DRAFT: every editable field diff rides the PATCH (spec §6.2 edit surface)", () => {
    // One comprehensive draft edit — the whole editable band (reward,
    // deadline mode + bound, cutoff, file types, size cap) changes, so
    // each diff branch is pinned at once: the body carries EXACTLY the
    // changed server fields, rekeyed and retyped for the wire.
    const values: TaskFormValues = {
      ...taskFormFromTask(draftTask()),
      baseRewardPoints: "200",
      deadlineMode: "RELATIVE",
      durationMinutes: "4320",
      claimCutoffMinutes: "120",
      fileTypes: ["CSV", "XLSX"],
      maxFileSizeMb: "20",
    };
    const result = taskFormToUpdateBody(values, draftTask(), NOW);
    assert.equal(result.ok, true);
    assert.deepEqual(result.body, {
      base_reward_points: 200,
      deadline_mode: "RELATIVE",
      duration_minutes: 4320,
      claim_cutoff_minutes: 120,
      allowed_file_types: ["CSV", "XLSX"],
      max_file_size_bytes: 20 * 1024 * 1024,
      // FIXED -> RELATIVE: the stale fixed bound must NOT ride the body.
    });
    assert.ok(!("fixed_deadline_at" in result.body!));
  });

  test("DRAFT: a changed FIXED deadline rides as a UTC instant", () => {
    const values = {
      ...taskFormFromTask(draftTask()),
      fixedDeadlineLocal: "2026-11-15T09:00",
    };
    const result = taskFormToUpdateBody(values, draftTask(), NOW);
    assert.equal(result.ok, true);
    // The local wall time re-parses to the same instant the input
    // round-trip pinned in taskFormFromTask — zone-independent.
    assert.equal(
      result.body!.fixed_deadline_at,
      new Date("2026-11-15T09:00").toISOString(),
    );
  });

  test("PUBLISHED: contract diffs are EXCLUDED — an unchanged value must not ride either", () => {
    const task = draftTask({ status: "PUBLISHED", published_at: "2026-09-21T00:00:00Z" });
    const values = {
      ...taskFormFromTask(task),
      title: "更新后的标题",
      // Contract-looking changes on a published task...
      baseRewardPoints: "999",
      submissionSchema: '{"columns":["x"]}',
    };
    const result = taskFormToUpdateBody(values, task, NOW);
    assert.equal(result.ok, true);
    // ...never enter the body; only the presentation change rides.
    assert.deepEqual(result.body, { title: "更新后的标题" });
  });

  test("provided-only validation: an unchanged invalid band never blocks the save", () => {
    // A DRAFT whose deadline is already in the past (legal as a draft):
    // editing ONLY the title must not be blocked by the deadline band.
    const task = draftTask({ fixed_deadline_at: "2020-01-01T00:00:00.000Z" });
    const values = { ...taskFormFromTask(task), title: "仅改标题" };
    const result = taskFormToUpdateBody(values, task, NOW);
    assert.equal(result.ok, true);
    assert.deepEqual(result.body, { title: "仅改标题" });
  });

  test("a CHANGED field must pass its band (reward 0 refused client-side)", () => {
    const values = { ...taskFormFromTask(draftTask()), baseRewardPoints: "0" };
    const result = taskFormToUpdateBody(values, draftTask(), NOW);
    assert.equal(result.ok, false);
    assert.equal(result.errors.baseRewardPoints, "基础奖励积分必须大于 0");
  });

  test("a changed-but-unparseable schema text is refused client-side", () => {
    const values = { ...taskFormFromTask(draftTask()), submissionSchema: "{bad" };
    const result = taskFormToUpdateBody(values, draftTask(), NOW);
    assert.equal(result.ok, false);
    assert.equal(
      result.errors.submissionSchema,
      "提交校验规则必须是非空 JSON 对象",
    );
  });

  test("the load-bearing chain: create schema-less -> edit-in schema -> publish", () => {
    // Step 1: the create dialog accepts a schema-less DRAFT (DRAFT-legal).
    const createResult = taskFormToBody(readyForm(), NOW);
    assert.equal(createResult.ok, true);
    assert.equal(createResult.body?.submission_schema, null);

    // Step 2 (server): the created DRAFT echoes back without a schema.
    const task = draftTask();

    // Step 3: the edit dialog adds the schema; the diff body carries it.
    const editResult = taskFormToUpdateBody(
      {
        ...taskFormFromTask(task),
        submissionSchema: '{"columns":["platform","keyword"]}',
        submissionSchemaVersion: "1",
      },
      task,
      NOW,
    );
    assert.equal(editResult.ok, true);
    assert.deepEqual(editResult.body?.submission_schema, {
      columns: ["platform", "keyword"],
    });
    assert.equal(editResult.body?.submission_schema_version, 1);

    // Step 4: publish becomes available and is confirm-gated.
    const publish = lifecycleActions("DRAFT")[0];
    assert.equal(publish.verb, "publish");
    assert.equal(publish.confirmRequired, true);
  });

  test("frozenFieldText branches on details.fields, never the message", () => {
    const error = new ApiError({
      code: "VALIDATION_ERROR",
      message: "some unrelated message text",
      status: 400,
      details: { fields: ["base_reward_points", "deadline_mode"], status: "PUBLISHED" },
    });
    assert.equal(
      frozenFieldText(error),
      "以下字段在发布后已冻结，不可修改：基础奖励积分、截止模式",
    );
    // Any other failure shape: null (the generic path handles it).
    assert.equal(
      frozenFieldText(
        new ApiError({ code: "VALIDATION_ERROR", message: "x", status: 400, details: null }),
      ),
      null,
    );
    assert.equal(
      frozenFieldText(
        new ApiError({ code: "TASK_NOT_CLAIMABLE", message: "x", status: 409, details: null }),
      ),
      null,
    );
    assert.equal(frozenFieldText(new Error("network")), null);
    assert.deepEqual(envelopeFields(null), []);
    assert.deepEqual(envelopeFields({ fields: ["a", 3, "b"] }), ["a", "b"]);
  });

  test("describeEditError: frozen line > envelope message > network", () => {
    const frozen = describeEditError(
      new ApiError({
        code: "VALIDATION_ERROR",
        message: "server text",
        status: 400,
        details: { fields: ["allowed_file_types"] },
        requestId: "req-1",
      }),
    );
    assert.equal(frozen.summary, "以下字段在发布后已冻结，不可修改：允许的文件类型");
    assert.equal(frozen.requestId, "req-1");

    const generic = describeEditError(
      new ApiError({ code: "VALIDATION_ERROR", message: "任务标题不能为空", status: 400 }),
    );
    assert.equal(generic.summary, "任务标题不能为空");

    const network = describeEditError(new TypeError("offline"));
    assert.equal(network.summary, "网络异常，请检查连接后重试");
  });
});

describe("import row-error table cap (F4)", () => {
  test("caps at 50 with an accurate hidden count; data itself untouched", () => {
    const rows = Array.from({ length: 60 }, (_, index) => ({ n: index }));
    const { visible, hiddenCount } = capRowErrors(rows);
    assert.equal(visible.length, 50);
    assert.equal(visible[0].n, 0);
    assert.equal(hiddenCount, 10);
    assert.equal(rows.length, 60, "the in-memory list stays whole");
  });

  test("short lists pass through untouched", () => {
    const rows = [{ n: 1 }, { n: 2 }];
    const { visible, hiddenCount } = capRowErrors(rows);
    assert.equal(visible.length, 2);
    assert.equal(hiddenCount, 0);
  });
});

describe("taskStatusView (design §9: product wording, never raw enums)", () => {
  test("every status maps to zh-CN wording", () => {
    assert.deepEqual(taskStatusView("DRAFT"), { label: "草稿", tone: "muted" });
    assert.equal(taskStatusView("PUBLISHED").label, "已发布");
    assert.equal(taskStatusView("PAUSED").label, "已暂停");
    assert.equal(taskStatusView("CLOSED").label, "已关闭");
    assert.equal(taskStatusView("ARCHIVED").label, "已归档");
  });

  test("unknown statuses degrade, never throw", () => {
    assert.equal(taskStatusView("SOMETHING_NEW").label, "未知状态");
  });
});

describe("lifecycleActions (spec §6.2 table, mirrored for affordances)", () => {
  test("DRAFT offers only publish, behind an explicit confirm", () => {
    const actions = lifecycleActions("DRAFT");
    assert.equal(actions.length, 1);
    assert.equal(actions[0].verb, "publish");
    assert.equal(actions[0].confirmRequired, true);
    assert.match(actions[0].confirmBody, /立即对学生可见/);
    assert.match(actions[0].confirmBody, /冻结/);
  });

  test("PUBLISHED offers pause (direct) + close (danger confirm)", () => {
    const verbs = lifecycleActions("PUBLISHED").map((a) => a.verb);
    assert.deepEqual(verbs, ["pause", "close"]);
    const pause = lifecycleActions("PUBLISHED")[0];
    const close = lifecycleActions("PUBLISHED")[1];
    assert.equal(pause.confirmRequired, false);
    assert.equal(close.confirmRequired, true);
    assert.equal(close.buttonClass, "btn-danger");
    assert.match(close.confirmBody, /不可撤销/);
  });

  test("PAUSED offers resume + close; CLOSED offers archive only", () => {
    assert.deepEqual(
      lifecycleActions("PAUSED").map((a) => a.verb),
      ["resume", "close"],
    );
    const archive = lifecycleActions("CLOSED");
    assert.equal(archive.length, 1);
    assert.equal(archive[0].verb, "archive");
    assert.equal(archive[0].buttonClass, "btn-danger");
    assert.equal(archive[0].confirmRequired, true);
  });

  test("ARCHIVED is terminal: no actions render", () => {
    assert.deepEqual(lifecycleActions("ARCHIVED"), []);
  });

  test("button hierarchy (design §9): at most one primary; danger = destructive", () => {
    for (const status of ["DRAFT", "PUBLISHED", "PAUSED", "CLOSED"]) {
      const actions = lifecycleActions(status);
      const primaries = actions.filter(
        (action) => action.buttonClass === "btn-primary",
      );
      assert.ok(
        primaries.length <= 1,
        `${status} must not field competing primary buttons`,
      );
      for (const action of actions) {
        if (action.buttonClass === "btn-danger") {
          assert.equal(action.confirmRequired, true, `${status}/${action.verb}`);
        }
      }
    }
    // The one primary the workbench fields: publish from DRAFT.
    assert.equal(lifecycleActions("DRAFT")[0].buttonClass, "btn-primary");
  });
});

describe("create-form band mirrors (server authoritative)", () => {
  test("a ready FIXED form validates clean and maps to the wire body", () => {
    const result = taskFormToBody(readyForm(), NOW);
    assert.equal(result.ok, true);
    assert.deepEqual(result.errors, {});
    const body = result.body!;
    assert.equal(body.base_reward_points, 160);
    assert.equal(body.deadline_mode, "FIXED");
    assert.equal(body.max_file_size_bytes, 10 * 1024 * 1024); // §3.1 default
    assert.equal(body.submission_schema, null);
    assert.equal(body.submission_schema_version, null);
    assert.equal(body.fixed_deadline_at, new Date("2026-10-30T18:00").toISOString());
    assert.equal(body.duration_minutes, null);
    assert.equal(body.claim_cutoff_minutes, 60); // §3.1 default
    // §3.1's 通知关闭: the one-click form sends the policy OFF by default.
    assert.equal(body.notify_24h, false);
    assert.equal(body.notify_4h, false);
    assert.deepEqual(body.notification_channels, []);
  });

  test("RELATIVE maps duration and nulls the fixed deadline", () => {
    const result = taskFormToBody(
      form({
        ...readyForm(),
        deadlineMode: "RELATIVE",
        durationMinutes: "90",
      }),
      NOW,
    );
    assert.equal(result.ok, true);
    assert.equal(result.body?.duration_minutes, 90);
    assert.equal(result.body?.fixed_deadline_at, null);
  });

  test("empty title / description / non-positive reward are caught", () => {
    const errors = validateTaskForm(form({ title: "  ", description: "", baseRewardPoints: "0" }), NOW);
    assert.equal(errors.title, "请填写任务标题");
    assert.equal(errors.description, "请填写任务描述");
    assert.equal(errors.baseRewardPoints, "基础奖励积分必须大于 0");
  });

  test("over-255 title is caught; non-numeric reward is caught", () => {
    const errors = validateTaskForm(
      form({ title: "长".repeat(256), baseRewardPoints: "abc" }),
      NOW,
    );
    assert.match(errors.title ?? "", /255/);
    assert.equal(errors.baseRewardPoints, "基础奖励积分必须大于 0");
  });

  test("FIXED requires a future deadline; RELATIVE requires positive duration", () => {
    const missing = validateTaskForm(
      form({ deadlineMode: "FIXED", fixedDeadlineLocal: "" }),
      NOW,
    );
    assert.equal(missing.deadline, "固定截止模式必须设置截止时间");
    const past = validateTaskForm(
      form({ deadlineMode: "FIXED", fixedDeadlineLocal: "2020-01-01T10:00" }),
      NOW,
    );
    assert.equal(past.deadline, "截止时间必须晚于当前时间");
    const malformed = validateTaskForm(
      form({ deadlineMode: "FIXED", fixedDeadlineLocal: "not-a-date" }),
      NOW,
    );
    assert.equal(malformed.deadline, "截止时间格式不正确");
    const relative = validateTaskForm(
      form({ deadlineMode: "RELATIVE", durationMinutes: "0" }),
      NOW,
    );
    assert.equal(relative.deadline, "领取后计时模式必须设置正的时长（分钟）");
  });

  test("cutoff band, file-type set, size cap, schema JSON bands", () => {
    const errors = validateTaskForm(
      form({
        claimCutoffMinutes: "-1",
        fileTypes: [],
        maxFileSizeMb: "300",
        submissionSchema: "{not json",
      }),
      NOW,
    );
    assert.match(errors.claimCutoffMinutes ?? "", /不小于 0/);
    assert.equal(errors.fileTypes, "请至少选择一种允许的文件类型");
    assert.match(errors.maxFileSizeMb ?? "", /200 MB/);
    assert.equal(errors.submissionSchema, "提交校验规则必须是非空 JSON 对象");
  });

  test("schema parser accepts non-empty objects, rejects empties/arrays/scalars", () => {
    assert.deepEqual(parseSubmissionSchema('{"columns":["a"]}'), { columns: ["a"] });
    assert.equal(parseSubmissionSchema("{}"), null);
    assert.equal(parseSubmissionSchema("[]"), null);
    assert.equal(parseSubmissionSchema('"x"'), null);
    assert.equal(parseSubmissionSchema("{bad"), null);
  });
});

describe("importPreviewView (spec §7.1 step 4)", () => {
  function preview(overrides: Partial<ImportPreviewDto> = {}): ImportPreviewDto {
    return {
      task_id: "t1",
      total_rows: 12,
      valid_count: 9,
      error_count: 3,
      errors: [
        {
          code: "EMPTY_KEYWORD",
          message: "keyword 不能为空",
          row_number: 3,
          platform: "weibo",
          keyword: "",
        },
        {
          code: "DUPLICATE_IN_FILE",
          message: "文件内重复的 platform + keyword 组合",
          row_number: 2,
          platform: "weibo",
          keyword: "图书馆",
        },
        {
          code: "INVALID_ENCODING",
          message: "文件编码必须是 UTF-8",
          row_number: null,
        },
      ],
      preview_token: "tok",
      expires_at: "2026-09-20T12:15:00Z",
      ...overrides,
    };
  }

  test("counts text mirrors the server counts exactly", () => {
    const view = importPreviewView(preview());
    assert.equal(view.countsText, "共 12 行：可导入 9 行，存在问题 3 行");
  });

  test("row errors separate from file errors and sort by row number", () => {
    const view = importPreviewView(preview());
    assert.equal(view.rowErrors.length, 2);
    assert.equal(view.fileErrors.length, 1);
    // Arrived 3-before-2; the view renders 2 first (sorted by row).
    assert.equal(view.rowErrors[0].where, "第 2 行");
    assert.equal(view.rowErrors[1].where, "第 3 行");
    assert.equal(view.fileErrors[0].where, "文件");
  });

  test("row errors carry the offending pair for the table columns", () => {
    const view = importPreviewView(preview());
    assert.equal(view.rowErrors[0].platform, "weibo");
    assert.equal(view.rowErrors[0].keyword, "图书馆");
  });

  test("confirm gating: valid rows + live token", () => {
    assert.equal(importPreviewView(preview()).canConfirm, true);

    const noValid = importPreviewView(preview({ valid_count: 0, preview_token: "tok" }));
    assert.equal(noValid.canConfirm, false);
    assert.equal(noValid.confirmHint, "没有可导入的行：请修正问题后重新上传。");

    const expired = importPreviewView(
      preview({ preview_token: null, expires_at: null }),
    );
    assert.equal(expired.canConfirm, false);
    assert.equal(expired.confirmHint, "预览已过期，请重新上传文件获取新的预览。");
  });
});

describe("review-queue copy", () => {
  test("claim/claim-lock wording never renders raw enums (design §9)", () => {
    assert.equal(reviewStatusView("PENDING_REVIEW").label, "待审核");
    assert.equal(reviewStatusView("REVISION_REQUIRED").label, "待修改");
    assert.equal(reviewStatusView("NOVEL_CODE").label, "待处理");
    assert.equal(rewardLockView("PROVISIONAL").label, "已锁定（待确认）");
    assert.equal(rewardLockView("INVALIDATED").label, "已作废");
  });

  test("locked tier line explains the percentage tier + points; nulls read 未锁定", () => {
    assert.equal(
      lockedTierText({ reward_tier_locked: 100, locked_reward_points: 160 }),
      "100% 奖励档（原档位 T100） · 160 积分",
    );
    assert.equal(
      lockedTierText({ reward_tier_locked: null, locked_reward_points: null }),
      "未锁定",
    );
    assert.equal(versionText(2), "第 2 版");
  });

  test("queue status badges dedupe identical claim/review labels", () => {
    // UNDER_REVIEW claim and PENDING_REVIEW both render 待审核 -> one badge.
    assert.deepEqual(
      reviewQueueStatusBadges({
        claim_status: "UNDER_REVIEW",
        review_status: "PENDING_REVIEW",
      }),
      [{ label: "待审核", tone: "info" }],
    );
    // Distinct labels both render.
    assert.deepEqual(
      reviewQueueStatusBadges({
        claim_status: "REVISION_REQUIRED",
        review_status: "APPROVED",
      }),
      [
        { label: "待修改", tone: "warning" },
        { label: "已通过", tone: "success" },
      ],
    );
    assert.deepEqual(
      reviewQueueStatusBadges({
        claim_status: "REVISION_REQUIRED",
        review_status: "REVISION_REQUIRED",
      }),
      [{ label: "待修改", tone: "warning" }],
    );
  });

  test("the invalidate warning is prominent AND names the consequences", () => {
    assert.match(INVALIDATE_WARNING_TEXT, /取消/);
    assert.match(INVALIDATE_WARNING_TEXT, /奖励与积分/);
    assert.match(INVALIDATE_WARNING_TEXT, /重新提交/);
    assert.match(INVALIDATE_WARNING_TEXT, /审计记录不可删除/);
  });

  test("note/reason blank mirror: whitespace-only text is not ready", () => {
    assert.equal(reviewTextReady("  "), false);
    assert.equal(reviewTextReady("　"), false); // full-width space
    assert.equal(reviewTextReady(" x "), true);
  });

  test("report status wording maps the §23 lifecycle", () => {
    assert.deepEqual(reportStatusView("OPEN"), { label: "待处理", tone: "warning" });
    assert.equal(reportStatusView("HANDLED").label, "已处理");
    assert.equal(reportStatusView("DISMISSED").label, "已驳回");
  });
});

describe("moderationRowView (privacy choke point, spec §21.4/§40)", () => {
  const dto: ModerationCommentDto = {
    id: "c1",
    task_id: "t1",
    parent_id: null,
    content: "匿名评论内容",
    is_anonymous: true,
    author_display: "匿名用户",
    created_at: "2026-09-20T10:00:00Z",
    updated_at: "2026-09-20T10:00:00Z",
    edited: false,
    deleted: false,
    moderation_key: "mk-123",
    hard_hidden: false,
  };

  test("view shape is EXACTLY the display fields (no identity seam)", () => {
    const view = moderationRowView(dto, (iso) => Date.parse(iso));
    assert.deepEqual(Object.keys(view).sort(), [
      "authorDisplay",
      "content",
      "createdAtMs",
      "deleted",
      "edited",
      "hardHidden",
      "id",
      "isAnonymous",
      "moderationKey",
    ]);
    assert.equal(view.authorDisplay, "匿名用户");
    assert.equal(view.moderationKey, "mk-123");
    assert.equal(view.createdAtMs, Date.parse("2026-09-20T10:00:00Z"));
  });

  test("tombstones carry null content with the flags intact", () => {
    const view = moderationRowView(
      { ...dto, content: null, deleted: true },
      (iso) => Date.parse(iso),
    );
    assert.equal(view.content, null);
    assert.equal(view.deleted, true);
  });
});

describe("collaborator permission labels (spec §4.2)", () => {
  test("the closed set has the four frozen capabilities", () => {
    assert.deepEqual(
      COLLABORATOR_PERMISSIONS.map((option) => option.value),
      ["VIEW_TASK", "MANAGE_ASSIGNMENTS", "REVIEW_SUBMISSIONS", "MODERATE_COMMUNITY"],
    );
  });

  test("labels resolve; unknown codes degrade to the raw code", () => {
    assert.deepEqual(permissionLabels(["VIEW_TASK", "REVIEW_SUBMISSIONS"]), [
      "查看任务",
      "审核提交",
    ]);
    assert.deepEqual(permissionLabels(["FUTURE_CODE"]), ["FUTURE_CODE"]);
  });
});

describe("default submission schema per structured type (defect #22)", () => {
  test("each structured type has a default template that parses as a JSON object", () => {
    for (const type of ["CSV", "XLSX", "SQLITE"] as const) {
      const parsed = parseSubmissionSchema(defaultSchemaFor([type]));
      assert.notEqual(parsed, null, `${type} template must parse`);
    }
  });

  test("templates carry the canonical required_columns shape, not an ad-hoc one", () => {
    const parsed = parseSubmissionSchema(defaultSchemaFor(["CSV"]));
    assert.ok(Array.isArray((parsed as Record<string, unknown>)["required_columns"]));
  });

  test("XLSX defaults to a sheet selector; SQLITE to a table selector", () => {
    assert.deepEqual(
      (parseSubmissionSchema(defaultSchemaFor(["XLSX"])) as Record<string, unknown>)["source_selector"],
      { sheet_name: "Sheet1" },
    );
    assert.deepEqual(
      (parseSubmissionSchema(defaultSchemaFor(["SQLITE"])) as Record<string, unknown>)["source_selector"],
      { table_name: "records" },
    );
  });

  test("a multi-type selection resolves by selector specificity: SQLITE > XLSX > CSV; none -> empty", () => {
    assert.match(defaultSchemaFor(["CSV", "SQLITE"]), /table_name/);
    assert.match(defaultSchemaFor(["CSV", "XLSX"]), /sheet_name/);
    assert.equal(defaultSchemaFor([]), "");
  });

  test("auto-fill only touches a pristine field: empty or a known template", () => {
    assert.equal(shouldAutoFillSchema(""), true);
    assert.equal(shouldAutoFillSchema(defaultSchemaFor(["CSV"])), true);
    assert.equal(shouldAutoFillSchema(defaultSchemaFor(["SQLITE"])), true);
    assert.equal(shouldAutoFillSchema('{"required_columns":[]}'), false);
  });
});

describe("file facts line (detail head)", () => {
  test("detected type wins; a null detection falls back to the declared type", () => {
    assert.equal(
      fileFactsText({
        original_filename: "采集.xlsx",
        declared_type: "XLSX",
        detected_type: "XLSX",
        file_size: 2048,
      }),
      "采集.xlsx · XLSX · 2.0 KB",
    );
    assert.equal(
      fileFactsText({
        original_filename: "重命名.bin",
        declared_type: "CSV",
        detected_type: null,
        file_size: 1048576,
      }),
      "重命名.bin · CSV · 1.0 MB",
    );
  });
});

describe("the simplification batch (spec 2026-10-23: P1 optional schema + P2 one-click create)", () => {
  const base = {
    ...EMPTY_TASK_FORM,
    title: "采集任务",
    description: "说明",
    durationMinutes: "10080",
  };

  test("EMPTY_TASK_FORM carries the one-click defaults (spec §3.1)", () => {
    assert.equal(EMPTY_TASK_FORM.baseRewardPoints, "10");
    assert.equal(EMPTY_TASK_FORM.claimCutoffMinutes, "60");
    assert.equal(EMPTY_TASK_FORM.maxFileSizeMb, "10");
    assert.equal(EMPTY_TASK_FORM.durationMinutes, "10080"); // seven days
    assert.equal(EMPTY_TASK_FORM.rarity, "NORMAL");
    assert.equal(EMPTY_TASK_FORM.targetCount, ""); // required, author-supplied
  });

  test("targetCount: required, integer, 1-200 (the target_count band)", () => {
    const cases: Array<[string, boolean]> = [
      ["", true],
      ["0", true],
      ["201", true],
      ["abc", true],
      ["1", false],
      ["200", false],
      ["25", false],
    ];
    for (const [value, shouldErr] of cases) {
      const errors = validateTaskForm({ ...base, targetCount: value }, 0);
      assert.equal(errors.targetCount !== undefined, shouldErr, `value=${value}`);
    }
    assert.match(
      validateTaskForm({ ...base, targetCount: "201" }, 0).targetCount!,
      /1-200/,
    );
  });

  test("the create body carries target_count", () => {
    const result = taskFormToBody({ ...base, targetCount: "25" }, 0);
    assert.equal(result.ok, true);
    assert.equal(result.body?.target_count, 25);
  });

  test("an empty schema field is create-legal (schema optional now)", () => {
    const result = taskFormToBody(
      { ...base, targetCount: "5", submissionSchema: "", submissionSchemaVersion: "" },
      0,
    );
    assert.equal(result.ok, true);
    assert.equal(result.body?.submission_schema, null);
  });

  test("the days<->minutes helpers keep the primary field integral", () => {
    assert.equal(daysToMinutesInput("7"), "10080");
    assert.equal(daysToMinutesInput(""), "");
    assert.equal(daysToMinutesInput("abc"), "");
    assert.equal(minutesToDaysInput("10080"), "7");
    assert.equal(minutesToDaysInput(""), "");
    assert.equal(minutesToDaysInput("90"), "0.06"); // off-day values surface as-is
  });

  test("TASK_UNITS_REQUIRED maps to the friendly publish copy", () => {
    const error = new ApiError({
      code: "TASK_UNITS_REQUIRED",
      message: "【请先设置完成人数（任务单元）再发布】", // server wrapper noise
      details: null,
      status: 409,
      requestId: "req-1",
    });
    const view = describeTaskMutationError(error, "fallback");
    assert.equal(view.summary, PUBLISH_UNITS_REQUIRED_HINT);
  });

  // --- notification policy (spec §3.1 通知关闭 + §3.2 高级折叠保留通知通道) ---

  test("notifications default OFF in the one-click form (spec §3.1)", () => {
    assert.equal(EMPTY_TASK_FORM.notify24h, false);
    assert.equal(EMPTY_TASK_FORM.notify4h, false);
    assert.deepEqual(EMPTY_TASK_FORM.notificationChannels, []);
  });

  test("the create body carries the form's notification choices", () => {
    const result = taskFormToBody(
      {
        ...base,
        targetCount: "5",
        notify24h: true,
        notify4h: false,
        notificationChannels: ["IN_APP"],
      },
      0,
    );
    assert.equal(result.ok, true);
    assert.equal(result.body?.notify_24h, true);
    assert.equal(result.body?.notify_4h, false);
    assert.deepEqual(result.body?.notification_channels, ["IN_APP"]);
  });

  test("reminders ON with zero channels is a client band error", () => {
    const errors = validateTaskForm(
      {
        ...base,
        targetCount: "5",
        notify24h: true,
        notify4h: false,
        notificationChannels: [],
      },
      0,
    );
    assert.match(errors.notificationChannels!, /至少选择一个通知通道/);
    // and OFF with zero channels stays create-legal (the default).
    const legal = validateTaskForm(
      { ...base, targetCount: "5", notificationChannels: [] },
      0,
    );
    assert.equal(legal.notificationChannels, undefined);
  });

  test("taskFormFromTask round-trips the stored notification policy", () => {
    const values = taskFormFromTask(
      draftTask({
        notify_24h: false,
        notify_4h: true,
        notification_channels: ["EMAIL"],
      }),
    );
    assert.equal(values.notify24h, false);
    assert.equal(values.notify4h, true);
    assert.deepEqual(values.notificationChannels, ["EMAIL"]);
  });

  test("notification policy stays editable after publish (presentation field)", () => {
    const task = draftTask({
      status: "PUBLISHED",
      published_at: "2026-09-21T00:00:00Z",
    });
    const values = {
      ...taskFormFromTask(task),
      notify24h: false,
      notificationChannels: ["EMAIL"] as typeof EMPTY_TASK_FORM.notificationChannels,
    };
    const result = taskFormToUpdateBody(values, task, NOW);
    assert.equal(result.body?.notify_24h, false);
    assert.deepEqual(result.body?.notification_channels, ["EMAIL"]);
    // Unchanged policy stays home (diff-only PATCH).
    const untouched = taskFormToUpdateBody(taskFormFromTask(task), task, NOW);
    assert.equal(untouched.body?.notify_24h, undefined);
    assert.equal(untouched.body?.notification_channels, undefined);
  });

  // --- the publish precondition (task brief P1.3: 前置提示 before the call) ---

  test("publishBlockedReason: only a zero-unit DRAFT is pre-blocked", () => {
    assert.equal(
      publishBlockedReason("DRAFT", 0),
      PUBLISH_UNITS_REQUIRED_HINT,
    );
    assert.equal(publishBlockedReason("DRAFT", 3), null);
    // Unknown counts (statistics still loading / failed) never block: the
    // server remains the verdict.
    assert.equal(publishBlockedReason("DRAFT", null), null);
    // The gate is the FIRST publish only — PAUSED resumes regardless.
    assert.equal(publishBlockedReason("PAUSED", 0), null);
    assert.equal(publishBlockedReason("PUBLISHED", 0), null);
  });
});


describe("submission schema summary (readable detail view)", () => {
  test("summarizes the canonical DSL: columns, selector, row bounds, extra columns", () => {
    const summary = submissionSchemaSummary(
      {
        source_selector: { table_name: "records" },
        min_rows: 1,
        max_rows: 50,
        allow_extra_columns: true,
        required_columns: [
          { name: "url", type: "string", unique: true },
          { name: "title", type: "string" },
        ],
        optional_columns: [{ name: "note", type: "string", nullable: true }],
      },
      2,
    );
    assert.ok(summary !== null);
    assert.equal(summary.versionText, "版本 v2");
    assert.deepEqual(summary.required, [
      { name: "url", type: "string", unique: true, nullable: false },
      { name: "title", type: "string", unique: false, nullable: false },
    ]);
    assert.deepEqual(summary.optional, [
      { name: "note", type: "string", unique: false, nullable: true },
    ]);
    assert.deepEqual(summary.selectors, ["数据表：records"]);
    assert.equal(summary.rowRange, "1–50 行");
    assert.equal(summary.allowExtraColumns, true);
    assert.deepEqual(summary.unknownKeys, []);
  });

  test("unknown top-level keys (legacy shape) surface as other rules; null schema is null", () => {
    const summary = submissionSchemaSummary(
      { columns: ["platform", "keyword"] },
      1,
    );
    assert.ok(summary !== null);
    assert.equal(summary.versionText, "版本 v1");
    assert.deepEqual(summary.unknownKeys, ["columns"]);
    assert.equal(submissionSchemaSummary(null, 1), null);
  });
});
