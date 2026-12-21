"use client";
/**
 * Teacher task workbench list (spec §41; patterns §8/§9; design §8
 * Teacher, §9 Tables): own + collaborated tasks, EVERY status including
 * DRAFT, one offset page at a time with load-more (server-backed
 * pagination). A lightweight client-side search/status filter narrows
 * the loaded rows (the list endpoint carries no query parameters).
 *
 * Rows carry the lifecycle verbs (the pure `lifecycleActions` model —
 * confirm-on-destructive/publish) and the create dialog is the only
 * mutation besides them. After a transition the row updates FROM THE
 * SERVER VERDICT (`TaskTransitionResponse.status`), never a client
 * guess; a created DRAFT is prepended from the create echo.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  EmptyState,
  SectionError,
  SectionSkeleton,
} from "@/components/ui/sectionStates";
import { formatDurationShort } from "@/lib/duration";
import { hasMorePages, mergeOffsetPage } from "@/lib/offsetPages";
import { formatDeadlineDateTime, parseServerInstant } from "@/lib/time";
import { rarityView } from "@/lib/tasks/display";

import {
  listTeacherTasks,
  type TaskTransitionDto,
  type TeacherTaskDto,
  type TeacherTaskListItemDto,
} from "./teacherApi";
import { taskStatusView } from "./teacherView";
import { CreateTaskDialog } from "./CreateTaskDialog";
import { TaskLifecycleActions } from "./TaskLifecycleActions";
import { Button } from "@/components/ui/button";

const PAGE_SIZE = 20;

const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "全部状态" },
  { value: "DRAFT", label: "草稿" },
  { value: "PUBLISHED", label: "已发布" },
  { value: "PAUSED", label: "已暂停" },
  { value: "CLOSED", label: "已关闭" },
  { value: "ARCHIVED", label: "已归档" },
] as const;

function relativeDurationText(minutes: number | null): string {
  if (minutes === null) {
    return "领取后限时";
  }
  const text = formatDurationShort(minutes);
  return text === "—" ? "领取后限时" : `领取后 ${text}`;
}

export function TeacherTasksView() {
  const [items, setItems] = useState<TeacherTaskListItemDto[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<unknown>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [reloadSeed, setReloadSeed] = useState(0);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  useEffect(() => {
    // The effect only STARTS the fetch; setStates land in async callbacks.
    let cancelled = false;
    listTeacherTasks({ limit: PAGE_SIZE, offset: 0 }).then(
      (page) => {
        if (!cancelled) {
          setItems(page.items);
          setTotal(page.total);
          setPhase("ready");
        }
      },
      (cause: unknown) => {
        if (!cancelled) {
          setError(cause);
          setPhase("error");
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadSeed]);

  const retry = useCallback(() => {
    setPhase("loading");
    setReloadSeed((seed) => seed + 1);
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingMore) {
      return;
    }
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await listTeacherTasks({ limit: PAGE_SIZE, offset: items.length });
      setItems((previous) => mergeOffsetPage(previous, page.items, (row) => row.id));
      setTotal(page.total);
    } catch (cause) {
      // Non-fatal (the loaded rows stay usable) but never silent: the
      // inline message + retry render below the button (the T8 fold).
      setMoreError(cause);
    } finally {
      setLoadingMore(false);
    }
  }, [items.length, loadingMore]);

  /** Apply a lifecycle verdict to its row (the response IS the new state). */
  const onTransitioned = useCallback((transition: TaskTransitionDto) => {
    setItems((previous) =>
      previous.map((item) =>
        item.id === transition.task_id
          ? { ...item, status: transition.status }
          : item,
      ),
    );
  }, []);

  /** A created DRAFT prepends from the create echo (server-confirmed). */
  const onCreated = useCallback((task: TeacherTaskDto) => {
    setItems((previous) => [task, ...previous]);
    setTotal((previous) => (previous === null ? 1 : previous + 1));
    setCreateOpen(false);
  }, []);

  const filteredItems = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) {
        return false;
      }
      if (normalized.length === 0) {
        return true;
      }
      return item.title.toLowerCase().includes(normalized);
    });
  }, [items, query, statusFilter]);

  const filtering = query.trim().length > 0 || statusFilter !== "all";

  function clearFilters() {
    setQuery("");
    setStatusFilter("all");
  }

  return (
    <>
      <div className="section-head">
        <p className="list-count">
          {total !== null ? `共 ${total} 个任务（含协作）` : null}
        </p>
        <Button
          variant="primary"
          onClick={() => setCreateOpen(true)}
        >
          新建任务
        </Button>
      </div>

      {phase === "loading" ? (
        <SectionSkeleton lines={6} />
      ) : phase === "error" ? (
        <SectionError error={error} onRetry={retry} retryLabel="重新加载" />
      ) : items.length === 0 ? (
        <EmptyState
          title="还没有任务"
          hint="创建第一个任务草稿，导入任务单元后即可发布给学生领取"
        >
          <Button
            variant="primary"
            onClick={() => setCreateOpen(true)}
          >
            新建任务
          </Button>
        </EmptyState>
      ) : (
        <>
          <form
            className="panel"
            onSubmit={(event) => event.preventDefault()}
            aria-label="任务筛选"
          >
            <div className="form-grid">
              <div className="field">
                <label className="field-label" htmlFor="teacher-task-search">
                  搜索任务
                </label>
                <input
                  id="teacher-task-search"
                  className="input"
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="输入任务标题关键词"
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="teacher-task-status">
                  状态筛选
                </label>
                <select
                  id="teacher-task-status"
                  className="input"
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                >
                  {STATUS_FILTER_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="row-actions">
              <span className="field-hint" role="status">
                已加载 {items.length} 个任务，当前显示 {filteredItems.length} 个
              </span>
              {filtering ? (
                <Button variant="ghost" onClick={clearFilters}>
                  清空筛选
                </Button>
              ) : null}
            </div>
          </form>

          {filteredItems.length === 0 ? (
            <EmptyState
              title="没有匹配的任务"
              hint="调整搜索关键词或状态筛选后重试"
            >
              <Button variant="secondary" onClick={clearFilters}>
                清空筛选
              </Button>
            </EmptyState>
          ) : (
            <>
              <p className="table-scroll-hint">左右滑动查看完整表格</p>
              <div className="table-scroll">
                <table className="staff-table" aria-label="我的任务（含协作）">
                  <thead>
                    <tr>
                      <th scope="col">标题</th>
                      <th scope="col">状态</th>
                      <th scope="col">稀有度</th>
                      <th scope="col">基础积分</th>
                      <th scope="col">截止</th>
                      <th scope="col">创建时间</th>
                      <th scope="col">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredItems.map((item) => (
                      <TaskRow
                        key={item.id}
                        item={item}
                        onTransitioned={onTransitioned}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <div className="list-footer">
            {total !== null ? (
              <p className="list-count">
                已加载 {items.length} / {total} 个任务
                {filtering ? `（筛选后显示 ${filteredItems.length} 个）` : ""}
              </p>
            ) : null}
            {hasMorePages(items.length, total ?? 0) ? (
              <Button
                variant="secondary"
                onClick={() => void loadMore()}
                disabled={loadingMore}
                aria-busy={loadingMore}
              >
                {loadingMore ? <span className="spinner" aria-hidden="true" /> : null}
                <span>加载更多</span>
              </Button>
            ) : null}
            {moreError !== null ? (
              <SectionError error={moreError} onRetry={() => void loadMore()} />
            ) : null}
          </div>
        </>
      )}

      <CreateTaskDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={onCreated}
      />
    </>
  );
}

function TaskRow({
  item,
  onTransitioned,
}: {
  item: TeacherTaskListItemDto;
  onTransitioned: (transition: TaskTransitionDto) => void;
}) {
  const status = taskStatusView(item.status);
  const rarity = rarityView(item.rarity);
  const createdMs = parseServerInstant(item.created_at);
  // A management list needs the absolute deadline or a human duration,
  // not raw minutes (patterns §14); urgency hints live on the student surface.
  const deadlineText =
    item.deadline_mode === "RELATIVE"
      ? relativeDurationText(item.duration_minutes)
      : item.fixed_deadline_at !== null
        ? formatDeadlineDateTime(parseServerInstant(item.fixed_deadline_at))
        : "截止时间待定";
  return (
    <tr>
      <td className="staff-cell-title">
        <Link className="link" href={`/teacher/tasks/${encodeURIComponent(item.id)}`}>
          {item.title}
        </Link>
      </td>
      <td>
        <span className={`badge badge-${status.tone}`}>{status.label}</span>
      </td>
      <td>
        <span className="rarity-badge" data-rarity={rarity.rarity}>
          {rarity.label}
        </span>
      </td>
      <td className="meta-num">{item.base_reward_points}</td>
      <td>{deadlineText}</td>
      <td>{formatDeadlineDateTime(createdMs)}</td>
      <td>
        <TaskLifecycleActions
          taskId={item.id}
          status={item.status}
          onTransitioned={onTransitioned}
          size="compact"
        />
      </td>
    </tr>
  );
}