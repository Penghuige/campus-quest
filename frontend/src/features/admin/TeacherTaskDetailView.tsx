"use client";
/**
 * Teacher workbench task detail (spec §41; patterns §8): the full
 * contract view (everything the owner configured, DRAFT readable) plus
 * the four management surfaces the brief pins — assignment import
 * (preview -> confirm -> refetch statistics), statistics (real rating
 * adapter values), collaborators, and community moderation.
 *
 * Access-denied UX (design §10): an unknown or unshared task answers
 * NOT_FOUND/PERMISSION_DENIED — both render the same explain-and-return
 * panel instead of a page of failing sections (the brief's
 * "another Teacher's unshared Task" case). Everything else keeps the
 * §10 triad per section.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { SectionError, SectionSkeleton } from "@/components/ui/sectionStates";
import { isApiError } from "@/lib/errors";
import { formatDeadlineDateTime, parseServerInstant } from "@/lib/time";
import { formatFileSize } from "@/lib/api/submissions";
import { formatDurationShort } from "@/lib/duration";
import { rarityView } from "@/lib/tasks/display";

import { getTeacherTask, type TaskTransitionDto, type TeacherTaskDto } from "./teacherApi";
import {
  publishBlockedReason,
  submissionSchemaSummary,
  taskEditable,
  taskStatusView,
} from "./teacherView";
import { TaskLifecycleActions } from "./TaskLifecycleActions";
import { EditTaskDialog } from "./EditTaskDialog";
import { AssignmentImport } from "./AssignmentImport";
import { CollaboratorsPanel } from "./CollaboratorsPanel";
import { CommunityModeration } from "./CommunityModeration";
import { TaskStatisticsPanel } from "./TaskStatisticsPanel";
import { Button } from "@/components/ui/button";

type DetailState =
  | { kind: "loading" }
  | { kind: "ready"; task: TeacherTaskDto }
  | { kind: "denied" }
  | { kind: "error"; error: unknown };

export function TeacherTaskDetailView({ taskId }: { taskId: string }) {
  const router = useRouter();
  const [state, setState] = useState<DetailState>({ kind: "loading" });
  const [reloadSeed, setReloadSeed] = useState(0);
  const [statsSeed, setStatsSeed] = useState(0);
  const [editOpen, setEditOpen] = useState(false);
  // The statistics panel owns the counts; this is the last landed total
  // tagged with its task id (a stale task's total must never decide the
  // publish precondition on another task's page).
  const [unitTotals, setUnitTotals] = useState<{ taskId: string; total: number } | null>(
    null,
  );

  useEffect(() => {
    // The effect only STARTS the fetch (the island rule): refetches after
    // a lifecycle verdict keep the previous detail visible until the
    // answer lands; `retry` re-enters loading as an event handler.
    let cancelled = false;
    getTeacherTask(taskId).then(
      (task) => {
        if (!cancelled) {
          setState({ kind: "ready", task });
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          if (isApiError(error) && isAccessDenied(error.code)) {
            setState({ kind: "denied" });
          } else {
            setState({ kind: "error", error });
          }
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [taskId, reloadSeed]);

  /** A lifecycle verdict re-reads the detail (contract fields freeze at publish). */
  const onTransitioned = useCallback(
    (transition: TaskTransitionDto) => {
      if (transition.status === "ARCHIVED") {
        // Archived tasks leave the workbench; back to the list.
        router.push("/teacher/tasks");
        return;
      }
      setReloadSeed((seed) => seed + 1);
    },
    [router],
  );

  /** A confirmed import bumps the statistics reload seed (patterns §3 boundary). */
  const onImported = useCallback(() => {
    setStatsSeed((seed) => seed + 1);
  }, []);

  /** The panel's landed read feeds the first-publish precondition. */
  const onTotalUnits = useCallback((statsTaskId: string, total: number) => {
    setUnitTotals({ taskId: statsTaskId, total });
  }, []);

  if (state.kind === "loading") {
    return <SectionSkeleton lines={6} />;
  }
  if (state.kind === "denied") {
    return (
      <div className="alert alert-error" role="alert">
        <p>
          <span className="alert-marker" aria-hidden="true">!</span>
          任务不存在，或您不是该任务的所有者 / 协作者，无法访问。
        </p>
        <p>
          <Link className="link" href="/teacher/tasks">
            返回任务管理
          </Link>
        </p>
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <SectionError
        error={state.error}
        onRetry={() => {
          setState({ kind: "loading" });
          setReloadSeed((seed) => seed + 1);
        }}
        retryLabel="重新加载"
      />
    );
  }

  const { task } = state;
  const status = taskStatusView(task.status);
  const rarity = rarityView(task.rarity);
  const createdMs = parseServerInstant(task.created_at);

  return (
    <>
      <div className="page-head task-detail-head">
        <div>
          <h1 className="page-title">{task.title}</h1>
          <p className="task-detail-badges">
            <span className={`badge badge-${status.tone}`}>{status.label}</span>
            <span className="rarity-badge" data-rarity={rarity.rarity}>
              {rarity.label}
            </span>
            <span className="page-subtitle">创建于 {formatDeadlineDateTime(createdMs)}</span>
          </p>
        </div>
        <div className="dialog-actions task-detail-actions">
          {taskEditable(task.status) ? (
            <Button
              variant="secondary"
              onClick={() => setEditOpen(true)}
            >
              编辑
            </Button>
          ) : null}
          <TaskLifecycleActions
            taskId={task.id}
            status={task.status}
            onTransitioned={onTransitioned}
            publishBlockedReason={publishBlockedReason(
              task.status,
              unitTotals?.taskId === task.id ? unitTotals.total : null,
            )}
          />
        </div>
      </div>

      <nav className="task-detail-nav" aria-label="页面分区">
        <a href="#task-config">任务配置</a>
        <a href="#task-operations">任务运营</a>
        <a href="#task-collaborators">协作者管理</a>
        <a href="#task-community">社区与举报</a>
      </nav>

      <section id="task-config" className="section" aria-label="任务配置">
        <div className="section-head">
          <h2 className="section-title">任务配置</h2>
        </div>
        <p className="task-description">{task.description}</p>
        <dl className="fact-rows">
          <div className="fact-row">
            <dt className="fact-label">基础奖励积分</dt>
            <dd className="fact-value meta-num">{task.base_reward_points}</dd>
          </div>
          <div className="fact-row">
            <dt className="fact-label">截止模式</dt>
            <dd className="fact-value">
              {task.deadline_mode === "RELATIVE"
                ? `领取后计时（${
                    task.duration_minutes !== null
                      ? formatDurationMinutesLabel(task.duration_minutes)
                      : "未设置"
                  }）`
                : task.fixed_deadline_at !== null
                  ? formatDeadlineDateTime(parseServerInstant(task.fixed_deadline_at))
                  : "固定截止（未设置）"}
            </dd>
          </div>
          <div className="fact-row">
            <dt className="fact-label">领取截止</dt>
            <dd className="fact-value">
              {task.claim_cutoff_minutes === 0
                ? "发布后立即截止"
                : `发布后 ${formatDurationMinutesLabel(task.claim_cutoff_minutes)}`}
            </dd>
          </div>
          <div className="fact-row">
            <dt className="fact-label">宽限期</dt>
            <dd className="fact-value">
              {task.grace_period_minutes === 0
                ? "无宽限期"
                : formatDurationMinutesLabel(task.grace_period_minutes)}
            </dd>
          </div>
          <div className="fact-row">
            <dt className="fact-label">允许文件类型</dt>
            <dd className="fact-value mono">{task.allowed_file_types.join("、") || "—"}</dd>
          </div>
          <div className="fact-row">
            <dt className="fact-label">单文件上限</dt>
            <dd className="fact-value">{formatFileSize(task.max_file_size_bytes)}</dd>
          </div>
          <div className="fact-row">
            <dt className="fact-label">提交校验规则</dt>
            <dd className="fact-value">
              {task.submission_schema !== null ? (
                <SubmissionSchemaBlock
                  schema={task.submission_schema}
                  version={task.submission_schema_version}
                />
              ) : (
                "未配置（宽松校验）"
              )}
            </dd>
          </div>
          {task.published_at !== null ? (
            <div className="fact-row">
              <dt className="fact-label">发布时间</dt>
              <dd className="fact-value">
                {formatDeadlineDateTime(parseServerInstant(task.published_at))}
              </dd>
            </div>
          ) : null}
          {task.closed_at !== null ? (
            <div className="fact-row">
              <dt className="fact-label">关闭时间</dt>
              <dd className="fact-value">
                {formatDeadlineDateTime(parseServerInstant(task.closed_at))}
              </dd>
            </div>
          ) : null}
        </dl>
      </section>

      {editOpen ? (
        <EditTaskDialog
          task={task}
          open={editOpen}
          onClose={() => setEditOpen(false)}
          onUpdated={() => {
            setEditOpen(false);
            setReloadSeed((seed) => seed + 1);
          }}
        />
      ) : null}

      <div id="task-operations" className="task-detail-group">
        <h2 className="section-title task-detail-group-title">任务运营</h2>
        <TaskStatisticsPanel
          taskId={task.id}
          reloadSeed={statsSeed}
          onTotalUnits={onTotalUnits}
        />
        <AssignmentImport taskId={task.id} onImported={onImported} />
      </div>
      <div id="task-collaborators" className="task-detail-group">
        <CollaboratorsPanel taskId={task.id} />
      </div>
      <div id="task-community" className="task-detail-group">
        <CommunityModeration taskId={task.id} />
      </div>
    </>
  );
}

function formatDurationMinutesLabel(minutes: number): string {
  const text = formatDurationShort(minutes);
  return text === "—" ? `${minutes} 分钟` : text;
}

function formatSchemaColumn(column: {
  name: string;
  type: string;
  unique: boolean;
  nullable: boolean;
}): string {
  const flags = [
    column.unique ? "唯一约束" : null,
    column.nullable ? "允许为空" : null,
  ].filter((flag): flag is string => flag !== null);
  return `${column.name}（${column.type}${flags.length > 0 ? `，${flags.join("，")}` : ""}）`;
}

function SubmissionSchemaBlock({
  schema,
  version,
}: {
  schema: Record<string, unknown>;
  version: number | null;
}) {
  const summary = submissionSchemaSummary(schema, version);
  if (summary === null) {
    return null;
  }
  const noStructuredRules =
    summary.required.length === 0 &&
    summary.optional.length === 0 &&
    summary.selectors.length === 0 &&
    summary.rowRange === null &&
    summary.allowExtraColumns === null &&
    summary.unknownKeys.length === 0;
  return (
    <div className="schema-summary">
      <p className="schema-summary-version">{summary.versionText}</p>
      {summary.required.length > 0 ? (
        <p>
          <span className="schema-summary-label">必填列：</span>
          {summary.required.map(formatSchemaColumn).join("、")}
        </p>
      ) : null}
      {summary.optional.length > 0 ? (
        <p>
          <span className="schema-summary-label">选填列：</span>
          {summary.optional.map(formatSchemaColumn).join("、")}
        </p>
      ) : null}
      {summary.selectors.length > 0 ? (
        <p>
          <span className="schema-summary-label">来源选择：</span>
          {summary.selectors.join("、")}
        </p>
      ) : null}
      {summary.rowRange !== null ? (
        <p>
          <span className="schema-summary-label">行数限制：</span>
          {summary.rowRange}
        </p>
      ) : null}
      {summary.allowExtraColumns !== null ? (
        <p>
          <span className="schema-summary-label">额外列：</span>
          {summary.allowExtraColumns ? "允许" : "不允许"}
        </p>
      ) : null}
      {summary.unknownKeys.length > 0 ? (
        <p>其他规则：{summary.unknownKeys.join("、")}</p>
      ) : null}
      {noStructuredRules ? <p>未声明具体列规则</p> : null}
      <details className="schema-raw">
        <summary>查看原始规则</summary>
        <pre className="report-sample">{JSON.stringify(schema, null, 2)}</pre>
      </details>
    </div>
  );
}

function isAccessDenied(code: string): boolean {
  return code === "NOT_FOUND" || code === "PERMISSION_DENIED";
}
