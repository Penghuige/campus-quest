"use client";
/**
 * AuditLogSearch — the read-only audit检索 page (spec §30; plan Task
 * 10 step 3): action / actor / target equality filters, fuzzy keyword
 * (`q`), half-open [created_from, created_to) time range, and a
 * default-hidden read-only noise filter (actions ending `_READ`) over
 * the newest-first offset page. No mutations exist on this surface, and
 * the anonymous-identity reveal deliberately does NOT live here — it
 * stays in the community-governance context's explicit dialog.
 *
 * Rows are admin-domain data (actor ids, reasons, §30 snapshots); the
 * details/before/after snapshots render collapsed (they can be large)
 * as pretty-printed JSON, verbatim — write-side redaction is the
 * backend's invariant, the reader adds and removes nothing.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import {
  EmptyState,
  SectionError,
  SectionSkeleton,
} from "@/components/ui/sectionStates";
import { hasMorePages, mergeOffsetPage } from "@/lib/offsetPages";
import { formatDeadlineDateTime, parseServerInstant } from "@/lib/time";

import { listAuditLogs, type AuditLogDto } from "@/lib/api/admin";
import {
  auditActionLabel,
  auditTargetHref,
  auditTargetTypeLabel,
  isReadOnlyAuditAction,
  roleLabel,
} from "./adminView";
import { Button } from "@/components/ui/button";

const PAGE_LIMIT = 20;

interface AuditFilters {
  action: string;
  actor: string;
  targetType: string;
  q: string;
  createdFromLocal: string;
  createdToLocal: string;
}

const EMPTY_FILTERS: AuditFilters = {
  action: "",
  actor: "",
  targetType: "",
  q: "",
  createdFromLocal: "",
  createdToLocal: "",
};

/** datetime-local wall time -> an ISO instant (empty/invalid -> undefined). */
function localToIso(value: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  const ms = new Date(trimmed).getTime();
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

function queryFor(filters: AuditFilters) {
  return {
    action: filters.action,
    actorUserId: filters.actor,
    targetType: filters.targetType,
    q: filters.q,
    createdFrom: localToIso(filters.createdFromLocal),
    createdTo: localToIso(filters.createdToLocal),
  };
}

export function AuditLogSearch() {
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS);
  const [items, setItems] = useState<AuditLogDto[]>([]);
  const [total, setTotal] = useState(0);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<unknown>(null);
  const [applied, setApplied] = useState<AuditFilters>(EMPTY_FILTERS);
  const [showReadOnly, setShowReadOnly] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listAuditLogs({
      limit: PAGE_LIMIT,
      ...queryFor(applied),
    }).then(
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
  }, [applied]);

  const loadMore = useCallback(async () => {
    if (loadingMore) {
      return;
    }
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await listAuditLogs({
        limit: PAGE_LIMIT,
        offset: items.length,
        ...queryFor(applied),
      });
      setItems((previous) => mergeOffsetPage(previous, page.items, (row) => row.id));
      setTotal(page.total);
    } catch (cause) {
      setMoreError(cause);
    } finally {
      setLoadingMore(false);
    }
  }, [applied, items.length, loadingMore]);

  const visibleItems = useMemo(
    () =>
      showReadOnly
        ? items
        : items.filter((row) => !isReadOnlyAuditAction(row.action)),
    [items, showReadOnly],
  );
  const hiddenReadCount = items.length - visibleItems.length;

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPhase("loading");
    setApplied({ ...filters });
  }

  return (
    <section className="section" aria-label="审计日志检索">
      <div className="section-head">
        <h2 className="section-title">审计日志</h2>
      </div>
      <p className="field-hint">
        只读检索。操作名 / 操作者用户 ID / 目标类型为精确匹配；关键词为模糊匹配；
        时间范围按记录创建时间筛选（包含开始时间、不包含结束时间）。默认隐藏读取类日志。
      </p>
      <form className="panel" onSubmit={onSearch}>
        <div className="form-grid">
          <div className="field">
            <label className="field-label" htmlFor="audit-filter-q">
              关键词（模糊匹配）
            </label>
            <input
              id="audit-filter-q"
              className="input"
              value={filters.q}
              onChange={(event) =>
                setFilters((previous) => ({ ...previous, q: event.target.value }))
              }
              placeholder="如 停用、2026、教师"
              maxLength={100}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="audit-filter-action">
              操作名（如 USER_SUSPENDED）
            </label>
            <input
              id="audit-filter-action"
              className="input mono"
              value={filters.action}
              onChange={(event) =>
                setFilters((previous) => ({ ...previous, action: event.target.value }))
              }
              placeholder="USER_SUSPENDED"
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="audit-filter-actor">
              操作者用户 ID
            </label>
            <input
              id="audit-filter-actor"
              className="input mono"
              value={filters.actor}
              onChange={(event) =>
                setFilters((previous) => ({ ...previous, actor: event.target.value }))
              }
              placeholder="00000000-0000-0000-0000-000000000000"
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="audit-filter-target">
              目标类型（如 system_setting）
            </label>
            <input
              id="audit-filter-target"
              className="input mono"
              value={filters.targetType}
              onChange={(event) =>
                setFilters((previous) => ({ ...previous, targetType: event.target.value }))
              }
              placeholder="system_setting"
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="audit-filter-from">
              开始时间（含）
            </label>
            <input
              id="audit-filter-from"
              className="input"
              type="datetime-local"
              value={filters.createdFromLocal}
              onChange={(event) =>
                setFilters((previous) => ({
                  ...previous,
                  createdFromLocal: event.target.value,
                }))
              }
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="audit-filter-to">
              结束时间（不含）
            </label>
            <input
              id="audit-filter-to"
              className="input"
              type="datetime-local"
              value={filters.createdToLocal}
              onChange={(event) =>
                setFilters((previous) => ({
                  ...previous,
                  createdToLocal: event.target.value,
                }))
              }
            />
          </div>
        </div>
        <div className="field">
          <label className="field-hint">
            <input
              type="checkbox"
              checked={showReadOnly}
              onChange={(event) => setShowReadOnly(event.target.checked)}
            />{" "}
            显示读取类日志
          </label>
        </div>
        <div className="dialog-actions">
          <Button type="submit" variant="primary" disabled={phase === "loading"}>
            检索
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setFilters(EMPTY_FILTERS);
              setShowReadOnly(false);
              setPhase("loading");
              setApplied(EMPTY_FILTERS);
            }}
          >
            清空条件
          </Button>
        </div>
      </form>

      {phase === "loading" ? (
        <SectionSkeleton lines={6} />
      ) : phase === "error" ? (
        <SectionError
          error={error}
          onRetry={() => {
            setPhase("loading");
            setApplied({ ...filters });
          }}
          retryLabel="重新加载"
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="没有匹配的审计记录"
          hint="调整过滤条件或时间范围后重新检索"
        />
      ) : (
        <>
          {visibleItems.length === 0 ? (
            <EmptyState
              title="当前结果均为读取类日志"
              hint="勾选「显示读取类日志」可查看这些读操作记录，或调整过滤条件"
            />
          ) : (
            <>
              <p className="table-scroll-hint">左右滑动查看完整表格</p>
              <div className="table-scroll">
                <table className="staff-table" aria-label="审计日志列表">
                  <thead>
                    <tr>
                      <th scope="col">时间</th>
                      <th scope="col">操作</th>
                      <th scope="col">操作者</th>
                      <th scope="col">目标</th>
                      <th scope="col">原因</th>
                      <th scope="col">快照</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleItems.map((row) => (
                      <AuditRow key={row.id} row={row} />
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <p className="list-footer">
            共 {total} 条
            {hiddenReadCount > 0
              ? `（当前已加载 ${hiddenReadCount} 条读取类日志已隐藏）`
              : ""}
            {hasMorePages(items.length, total) ? "" : "（已全部加载）"}
          </p>
          {hasMorePages(items.length, total) ? (
            <div className="load-more">
              <Button
                variant="secondary"
                onClick={() => void loadMore()}
                disabled={loadingMore}
                aria-busy={loadingMore}
              >
                {loadingMore ? <span className="spinner" aria-hidden="true" /> : null}
                <span>加载更多（{items.length}/{total}）</span>
              </Button>
              {moreError !== null ? (
                <SectionError error={moreError} onRetry={() => void loadMore()} />
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

function AuditRow({ row }: { row: AuditLogDto }) {
  const hasSnapshot =
    (row.details !== null && Object.keys(row.details).length > 0) ||
    row.before_snapshot !== null ||
    row.after_snapshot !== null;
  const targetHref = auditTargetHref(row.target_type, row.target_id);
  const targetTypeText = auditTargetTypeLabel(row.target_type);
  const shortTargetId = `${row.target_id.slice(0, 8)}${
    row.target_id.length > 8 ? "…" : ""
  }`;
  return (
    <tr>
      <td>
        <time className="notif-time" dateTime={row.created_at}>
          {formatDeadlineDateTime(parseServerInstant(row.created_at))}
        </time>
      </td>
      <td>
        <span title={row.action}>{auditActionLabel(row.action)}</span>
        <span className="mono audit-action-raw" title={row.action}>
          {row.action}
        </span>
      </td>
      <td>
        <span className="mono" title={row.actor_user_id}>
          {roleLabel(row.actor_role)} {row.actor_user_id.slice(0, 8)}…
        </span>
      </td>
      <td>
        {targetHref !== null ? (
          <Link className="link mono" href={targetHref} title={row.target_id}>
            {targetTypeText} {shortTargetId}
          </Link>
        ) : (
          <span className="mono" title={row.target_id}>
            {targetTypeText} {shortTargetId}
          </span>
        )}
      </td>
      <td>{row.reason ?? "—"}</td>
      <td>
        {hasSnapshot ? (
          <details>
            <summary>查看</summary>
            <div className="report-preview">
              {row.details !== null ? (
                <pre className="report-sample">
                  {JSON.stringify(row.details, null, 2)}
                </pre>
              ) : null}
              {row.before_snapshot !== null ? (
                <>
                  <p className="field-hint">变更前</p>
                  <pre className="report-sample">
                    {JSON.stringify(row.before_snapshot, null, 2)}
                  </pre>
                </>
              ) : null}
              {row.after_snapshot !== null ? (
                <>
                  <p className="field-hint">变更后</p>
                  <pre className="report-sample">
                    {JSON.stringify(row.after_snapshot, null, 2)}
                  </pre>
                </>
              ) : null}
            </div>
          </details>
        ) : (
          "—"
        )}
      </td>
    </tr>
  );
}