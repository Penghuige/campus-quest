"use client";
/**
 * My tasks / claim history page: a persistent home for every claim the
 * student owns — open work first (revision ahead of active), then
 * completed/abandoned/expired history. Built on the existing owner-scoped
 * `GET /api/v1/me/claims` endpoint so completed tasks are never
 * unreachable once the dashboard hero moves on.
 */
import Link from "next/link";
import { useCallback, useState } from "react";

import {
  EmptyState,
  SectionError,
  SectionSkeleton,
} from "@/components/ui/sectionStates";
import { useSection } from "@/lib/useSection";
import { listMyClaims, type MyClaimDto } from "@/lib/api/tasks";
import {
  claimActionLabel,
  claimStatusView,
  claimStepView,
  currentStepLabel,
  isActiveClaim,
  isRevisionClaim,
} from "@/lib/tasks/display";
import { partitionClaimsHistory } from "@/lib/tasks/history";
import {
  formatDeadlineDateTime,
  formatDeadlineSummary,
  parseServerInstant,
} from "@/lib/time";
import { useNow } from "@/lib/useNow";

const PAGE_SIZE = 50;

export function ClaimsHistoryView() {
  const now = useNow(60_000);
  const { state, retry } = useSection(
    () => listMyClaims({ limit: PAGE_SIZE, offset: 0 }),
    `GET /api/v1/me/claims?limit=${PAGE_SIZE}`,
  );
  const [extra, setExtra] = useState<MyClaimDto[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<unknown>(null);

  const loadMore = useCallback(async () => {
    if (state.status !== "ready" || loadingMore) {
      return;
    }
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await listMyClaims({
        limit: PAGE_SIZE,
        offset: state.data.items.length + extra.length,
      });
      setExtra((previous) => [...previous, ...page.items]);
    } catch (cause) {
      setMoreError(cause);
    } finally {
      setLoadingMore(false);
    }
  }, [extra.length, loadingMore, state]);

  if (state.status === "loading") {
    return <SectionSkeleton lines={5} />;
  }
  if (state.status === "error") {
    return <SectionError error={state.error} onRetry={retry} retryLabel="重新加载" />;
  }

  const items = [...state.data.items, ...extra];
  if (items.length === 0) {
    return (
      <EmptyState title="还没有领取过任务" hint="去协作广场挑一个项目开始吧">
        <Link className="btn btn-primary" href="/tasks">
          浏览项目
        </Link>
      </EmptyState>
    );
  }

  const { open, history } = partitionClaimsHistory(items);
  const canLoadMore = items.length < state.data.total;

  return (
    <div className="claims-history">
      <section className="section" aria-label="进行中的任务">
        <h2 className="section-title">进行中的任务（{open.length}）</h2>
        {open.length === 0 ? (
          <p className="field-hint">当前没有进行中的任务，可以从协作广场继续探索。</p>
        ) : (
          <ul className="claims-history-list">
            {open.map((claim) => (
              <ClaimCard key={claim.claim_id} claim={claim} now={now} />
            ))}
          </ul>
        )}
      </section>

      <section className="section" id="claims-history" aria-label="历史任务">
        <h2 className="section-title">历史任务（{history.length}）</h2>
        {history.length === 0 ? (
          <p className="field-hint">完成或结束的任务会保留在这里，方便随时回看。</p>
        ) : (
          <ul className="claims-history-list">
            {history.map((claim) => (
              <ClaimCard key={claim.claim_id} claim={claim} now={now} />
            ))}
          </ul>
        )}
      </section>

      {canLoadMore ? (
        <div className="list-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void loadMore()}
            disabled={loadingMore}
            aria-busy={loadingMore}
          >
            {loadingMore ? <span className="spinner" aria-hidden="true" /> : null}
            <span>
              加载更多任务（{items.length}/{state.data.total}）
            </span>
          </button>
          {moreError !== null ? (
            <SectionError error={moreError} onRetry={() => void loadMore()} />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ClaimCard({ claim, now }: { claim: MyClaimDto; now: number }) {
  const status = claimStatusView(claim.status);
  const revision = isRevisionClaim(claim.status);
  const terminal = !isActiveClaim(claim.status) && !revision;
  const steps = claimStepView(claim.status);
  return (
    <li>
      <Link className="claims-history-card" href={`/claims/${claim.claim_id}`}>
        <div className="claims-history-card-head">
          <span className={`badge badge-${status.tone}`}>{status.label}</span>
          <span className="claims-history-title">{claim.task_title}</span>
          <span className="claims-history-action">
            {claimActionLabel(claim.status)}
          </span>
        </div>
        <div className="claims-history-meta">
          {terminal ? (
            <span>
              {claim.status === "COMPLETED"
                ? "任务已完成"
                : `结束于 ${formatDeadlineDateTime(parseServerInstant(claim.grace_deadline_at))}`}
            </span>
          ) : (
            <span suppressHydrationWarning>
              {revision && claim.revision_deadline_at !== null
                ? `修改截止 ${formatDeadlineSummary(parseServerInstant(claim.revision_deadline_at), now)}`
                : `截止 ${formatDeadlineSummary(parseServerInstant(claim.deadline_at), now)}`}
            </span>
          )}
          {steps.linear ? (
            <span className="claims-history-step">
              当前步骤：{currentStepLabel(steps)}
            </span>
          ) : null}
          <span>
            {claim.status === "COMPLETED" && typeof claim.locked_reward_points === "number"
              ? `已获得 ${claim.locked_reward_points} 积分`
              : `基础奖励 ${claim.base_reward_points_snapshot} 积分`}
          </span>
        </div>
      </Link>
    </li>
  );
}