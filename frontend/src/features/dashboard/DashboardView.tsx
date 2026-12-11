"use client";
/**
 * Student dashboard island (spec §42; patterns §8 Student Dashboard
 * archetype): work requiring attention first (active + revision claims),
 * then points and nearest-reward progress beside the monthly rank
 * snapshot, then task discovery — deliberately NOT a wall of equal KPI
 * cards (design-system §8).
 *
 * Sections fetch INDEPENDENTLY and each renders its own §10 triad
 * (loading skeleton / empty / error + retry), so one failing endpoint
 * never blanks the page (patterns §5: parallel fetching, no waterfalls).
 * All figures are server state; nothing here recomputes a business rule.
 */
import Link from "next/link";

import {
  EmptyState,
  SectionCardsSkeleton,
  SectionError,
  SectionHeading,
  SectionSkeleton,
} from "@/components/ui/sectionStates";
import { useSection, type SectionState } from "@/components/ui/useSection";
import { listRewards, myWallet, type WalletDto } from "@/features/points/api";
import { monthlyBoard, type BoardDto } from "@/features/rankings/api";
import { listNotifications } from "@/features/notifications/api";
import { formatDeadlineSummary, parseServerInstant } from "@/lib/time";
import {
  listMyClaims,
  listTasks,
  type MyClaimDto,
  type MyClaimsPageDto,
  type TaskCardDto,
} from "@/features/tasks/api";
import { claimStatusView, claimStepView, currentStepLabel } from "@/features/tasks/display";
import { TaskCard } from "@/features/tasks/TaskCard";
import { useNow } from "@/features/tasks/useNow";

import {
  claimsSummaryView,
  nextActionView,
  rankSnapshotView,
  walletShelfView,
  withoutClaimedTasks,
  type NextActionView,
  type RewardsShelf,
} from "./sections";

import { COPY_GENERIC_FAIL } from "@/lib/errors";

/** Own-claims page size for the summary. V1 caps ACTIVE claims at 3
 * (spec §8.2), so the first page of 10 always covers every open claim. */
const CLAIMS_PAGE_LIMIT = 10;
const TASKS_PREVIEW_LIMIT = 3;
const NOTIFICATIONS_PREVIEW_LIMIT = 3;

export function DashboardView() {
  const now = useNow(60_000);
  // Claims feed BOTH the hero and the discovery dedup, so the fetch
  // lives here (one request, one triad) instead of inside a section.
  const claims = useSection(() => listMyClaims({ limit: CLAIMS_PAGE_LIMIT }), "GET /api/v1/me/claims?limit=10");

  return (
    <>
      {/* 海报拼接版 (owner 2026-11-26): the board is ONE 12-col grid — the
          hero (guidance = full-width banner, active/revision = half poster)
          plus every claim tile. The summary strip below takes points /
          rank / notifications as three glass cards; discovery stays last. */}
      <section className="home-board-section" aria-label="我的项目">
        <div className="board-head">
          <span className="board-eyebrow">FEATURED PROJECTS</span>
          <span className="board-dot" aria-hidden="true" />
          <span className="board-count">
            我的项目
            {claims.state.status === "ready"
              ? ` · 共 ${claims.state.data.items.length} 项待办与引导`
              : ""}
          </span>
        </div>
        <div className="home-board" id="home-board">
          {/* Doc #card-step-1 is ALWAYS on the board (owner 2026-11-26: the
              领取任务 block must not disappear once claims exist). It is the
              full-width banner; the next-action hero and every claim tile
              follow in the same 12-col grid. */}
          <StepOneBanner />
          <HeroSection state={claims.state} retry={claims.retry} now={now} />
          <ClaimsBoard state={claims.state} retry={claims.retry} now={now} />
        </div>
      </section>
      <div className="dash-band home-summary" id="home-summary">
        <PointsProgressSection />
        <RankSection />
        <NotificationsPreviewSection />
      </div>
      <TasksPreviewSection
        now={now}
        claims={claims.state.status === "ready" ? claims.state.data.items : []}
      />
    </>
  );
}

// --- STEP 01 banner: the doc's full-width 领取任务 poster -----------------------

function StepOneBanner() {
  return (
    <section className="poster-tile step-one" id="card-step-1" aria-label="启动第一个项目">
      <span className="poster-ribbon" aria-hidden="true">
        STEP 01 • 启动项目 • STEP 01
      </span>
      <span className="poster-watermark" aria-hidden="true">
        01
      </span>
      <span className="vertical-label" aria-hidden="true">
        • GET STARTED
      </span>
      <div className="step-one-inner">
        <div className="step-one-copy">
          <span className="step-one-badge">① 启动项目</span>
          <h2 className="step-one-title">
            启动第一个项目，<em>开始攒积分</em> 
          </h2>
          <p className="step-one-sub">完成项目获得积分，兑换你想要的奖励</p>
        </div>
        <Link className="step-one-cta" href="/tasks">
          浏览项目
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </Link>
      </div>
    </section>
  );
}

// --- hero: the one "当前最重要" next action ---------------------------------------

function HeroSection({
  state,
  retry,
  now,
}: {
  state: SectionState<MyClaimsPageDto>;
  retry: () => void;
  now: number;
}) {
  if (state.status === "loading") {
    return (
      <section className="hero hero-loading" id="home-hero" aria-label="当前最重要" aria-busy="true">
        <span className="skeleton skeleton-line" style={{ width: "30%" }} />
        <span className="skeleton skeleton-line" style={{ width: "55%" }} />
        <span className="skeleton skeleton-line" data-width="narrow" />
      </section>
    );
  }
  if (state.status === "error") {
    return (
      <section className="hero" id="home-hero" aria-label="当前最重要">
        <SectionError error={state.error} onRetry={retry} />
      </section>
    );
  }
  const next = nextActionView(state.data.items);
  if (next === null) {
    // The STEP 01 banner above already carries the 领取任务 guidance, so an
    // empty next-action no longer needs a second hero of its own.
    return null;
  }
  return <HeroAction next={next} now={now} />;
}

function HeroAction({ next, now }: { next: NextActionView; now: number }) {
  // Signature motif 1 (quest/progress): the hero carries the claim's
  // step position as a compact segment rail — the same node+segment
  // grammar as the claim page's strip, miniaturized. The visible
  // current-step text is the accessible name (no aria-label on a
  // generic <p> — AT ignores it there).
  const steps = claimStepView(next.status);
  const revision = next.kind === "revision";
  return (
    <section
      className="hero poster-tile"
      id="home-hero"
      data-variant={revision ? "revision" : "active"}
      aria-label="当前最重要"
    >
      <span className="poster-ribbon" aria-hidden="true">
        {revision ? "REVISION NEEDED • 老师退回" : "IN PROGRESS • 进行中"}
      </span>
      <span className="poster-watermark" aria-hidden="true">
        {revision ? "退回" : "进行"}
      </span>
      <span className="vertical-label" aria-hidden="true">
        {revision ? "RETURNED" : "IN PROGRESS"}
      </span>
      <p className="hero-eyebrow">
        {revision ? "老师退回修改，奖励档位已保留" : "进行中 · 最早截止"}
      </p>
      <h2 className="hero-title">{next.taskTitle}</h2>
      <div className="hero-row">
        {next.kind === "active" && next.deadlineAt !== null ? (
          <p className="hero-line" suppressHydrationWarning>
            截止 {formatDeadlineSummary(parseServerInstant(next.deadlineAt), now)}
          </p>
        ) : null}
        {steps.linear ? (
          <p className="hero-line">
            <span className="mini-rail" aria-hidden="true">
              {steps.steps.map((step) => (
                <span key={step.label} className="mini-rail-seg" data-state={step.state} />
              ))}
            </span>
            {currentStepLabel(steps)}
          </p>
        ) : null}
      </div>
      <Link
        className="btn btn-primary hero-cta"
        href={`/claims/${next.claimId}`}
      >
        {next.kind === "revision" ? "去修改提交" : "继续提交"}
      </Link>
    </section>
  );
}

// --- 进行中 / 待修改 claims（与 hero 同一张海报网格的其余卡片）----------------

function ClaimsBoard({
  state,
  retry,
  now,
}: {
  state: SectionState<MyClaimsPageDto>;
  retry: () => void;
  now: number;
}) {
  if (state.status === "loading") {
    return (
      <div className="board-state">
        <SectionSkeleton lines={3} />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="board-state">
        <SectionError error={state.error} onRetry={retry} />
      </div>
    );
  }
  const claims = state.data.items;
  // The BOARD carries EVERY claim — the hero merely repeats the most urgent
  // one. Filtering that claim out of the list left a lone claim's section
  // permanently empty (owner-reported defect 2026-10-23: "我领取的任务没显示");
  // the repeat in the hero is the accepted cost, the board is the complete set.
  if (claims.length === 0) {
    return (
      <div className="board-state">
        <EmptyState title="还没有进行中的项目" hint="去协作广场看看还有什么可领取的">
          <Link className="link" href="/tasks">
            浏览项目
          </Link>
        </EmptyState>
      </div>
    );
  }
  const { active, revision } = claimsSummaryView(claims);
  return (
    <>
      {revision.map((claim) => (
        <ClaimRow key={claim.claim_id} claim={claim} now={now} revision />
      ))}
      {active.map((claim) => (
        <ClaimRow key={claim.claim_id} claim={claim} now={now} />
      ))}
    </>
  );
}

function ClaimRow({
  claim,
  now,
  revision = false,
}: {
  claim: MyClaimDto;
  now: number;
  revision?: boolean;
}) {
  const status = claimStatusView(claim.status);
  const steps = claimStepView(claim.status);
  const variant = revision ? "revision" : status.tone === "info" ? "active" : "done";
  return (
    // Poster board (owner 2026-11-26): each claim is a poster tile in the
    // hero's grammar — ribbon/watermark/vertical label are decorative; the
    // badge text + node keep the non-color status cue. The whole tile is
    // the link, so the CTA chip is a span, never a nested button.
    <Link className="claim-row-link" href={`/claims/${claim.claim_id}`}>
      <div className="claim-row poster-tile" data-tone={status.tone} data-variant={variant}>
        <span className="poster-ribbon" aria-hidden="true">
          {revision
            ? "REVISION NEEDED • 老师退回"
            : variant === "done"
              ? "COMPLETED • 已完成"
              : "IN PROGRESS • 进行中"}
        </span>
        <span className="poster-watermark" aria-hidden="true">
          {revision ? "退回" : variant === "done" ? "完成" : "进行"}
        </span>
        <span className="vertical-label" aria-hidden="true">
          {revision ? "RETURNED" : variant === "done" ? "COMPLETED" : "IN PROGRESS"}
        </span>
        <span className="claim-node" aria-hidden="true" />
        <div className="claim-row-main">
          <div className="claim-row-top">
            <span className={`badge badge-${status.tone}`}>{status.label}</span>
            <span className="claim-title">{claim.task_title}</span>
          </div>
          {revision ? (
            <p className="claim-deadline">需要修改并重新提交，点进查看具体原因</p>
          ) : (
            <p className="claim-deadline" suppressHydrationWarning>
              截止 {formatDeadlineSummary(parseServerInstant(claim.deadline_at), now)}
            </p>
          )}
          {steps.linear ? (
            <p className="claim-steps">
              <span className="mini-rail" aria-hidden="true">
                {steps.steps.map((step) => (
                  <span key={step.label} className="mini-rail-seg" data-state={step.state} />
                ))}
              </span>
              {currentStepLabel(steps)}
            </p>
          ) : null}
          <div className="claim-foot">
            <span className="claim-reward">
              {revision
                ? "批注：老师已退回，请按意见修改后重交"
                : `预计奖励 +${claim.base_reward_points_snapshot} 积分`}
            </span>
            <span className="claim-cta">
              {revision ? "去修改提交" : variant === "done" ? "查看详情" : "继续提交"}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}

// --- points + nearest-reward progress -------------------------------------------

function PointsProgressSection() {
  const wallet = useSection(() => myWallet(), "GET /api/v1/points/me");
  const rewards = useSection(() => listRewards(), "GET /api/v1/rewards");

  return (
    <section className="section" aria-label="积分与奖励">
      <SectionHeading
        title="积分与奖励"
        action={<CircleArrowLink href="/rewards" label="查看积分奖励" />}
      />
      {wallet.state.status === "error" ? (
        <SectionError error={wallet.state.error} onRetry={wallet.retry} />
      ) : null}
      {rewards.state.status === "error" ? (
        <SectionError error={rewards.state.error} onRetry={rewards.retry} />
      ) : null}
      {wallet.state.status === "loading" ? <SectionSkeleton lines={3} /> : null}
      {wallet.state.status === "ready" ? (
        <WalletBody
          wallet={wallet.state.data}
          rewards={
            rewards.state.status === "ready"
              ? { status: "ready", items: rewards.state.data.items }
              : { status: rewards.state.status, items: [] }
          }
        />
      ) : null}
    </section>
  );
}

/**
 * The rewards shelf may still be loading (or failed) while the wallet is
 * ready. The empty copy ("暂无可兑换的奖励") is a SERVER-VERDICTED fact —
 * no purchasable item exists — so it renders ONLY on the ready shelf;
 * pending renders a skeleton line and a failed load a muted note (the
 * section error + retry already rendered above).
 */
function WalletBody({
  wallet,
  rewards,
}: {
  wallet: WalletDto;
  rewards: RewardsShelf;
}) {
  const shelf = walletShelfView(wallet, rewards);
  return (
    // Review round 2: the stat band lives on the PAGE GROUND — no card.
    // One dominant balance, the next-reward progress as the quest rail
    // (motif 1), earned/frozen/debt as quiet secondary facts.
    <div className="stat-block">
      <span className="metric-label">可用积分</span>
      <span className="stat-focus">{wallet.available_points}</span>
      <span className="metric-label stat-sub-label">累计获得 {wallet.earned_points}</span>
      {shelf.shelf === "loading" ? (
        <span className="skeleton skeleton-line" data-width="narrow" aria-label="正在加载可兑换奖励" />
      ) : null}
      {shelf.shelf === "unavailable" ? (
        <p className="progress-note">{COPY_GENERIC_FAIL}</p>
      ) : null}
      {shelf.shelf === "verdict" &&
      shelf.progress.status === "ready" &&
      shelf.progress.rewardName !== null &&
      shelf.progress.rewardCost !== null ? (
        <div className="goal-rail-block">
          <div
            className="goal-rail"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={shelf.progress.rewardCost}
            aria-valuenow={Math.min(shelf.progress.availablePoints, shelf.progress.rewardCost)}
            aria-label={`距离兑换「${shelf.progress.rewardName}」的进度`}
          >
            <div
              className="goal-rail-fill"
              style={{ width: `${Math.round(shelf.progress.ratio * 100)}%` }}
            />
            <span
              className="goal-rail-node"
              data-reached={shelf.progress.remainingPoints === null}
              aria-hidden="true"
            />
          </div>
          <p className="progress-note">
            {shelf.progress.remainingPoints === null
              ? `「${shelf.progress.rewardName}」（${shelf.progress.rewardCost} 积分）现在就可以兑换`
              : `距兑换「${shelf.progress.rewardName}」还差 ${shelf.progress.remainingPoints} 积分`}
          </p>
        </div>
      ) : null}
      {shelf.shelf === "verdict" && shelf.progress.status === "empty" ? (
        <p className="progress-note">暂无可兑换的奖励，完成项目先攒积分吧</p>
      ) : null}
      {shelf.pointDebt > 0 ? (
        <p className="progress-note">
          当前积分透支 {shelf.pointDebt}（可用与可花费已按 0 显示），新获得的积分会先偿还透支部分
        </p>
      ) : null}
      {shelf.frozenPoints > 0 ? (
        <p className="progress-note">
          有 {shelf.frozenPoints} 积分冻结在兑换申请中，兑换以可花费余额为准
        </p>
      ) : null}
    </div>
  );
}

// --- monthly rank snapshot --------------------------------------------------------

function RankSection() {
  const { state, retry } = useSection(() => monthlyBoard(5), "GET /api/v1/rankings/monthly?limit=5");

  return (
    <section className="section" aria-label="本月排名">
      <SectionHeading
        title="本月排名"
        action={<CircleArrowLink href="/rankings" label="查看排行榜" ochre />}
      />
      {state.status === "loading" ? <SectionSkeleton lines={3} /> : null}
      {state.status === "error" ? (
        <SectionError error={state.error} onRetry={retry} />
      ) : null}
      {state.status === "ready" ? <RankBody board={state.data} /> : null}
    </section>
  );
}

function RankBody({ board }: { board: BoardDto }) {
  const view = rankSnapshotView(board);
  if (view.status === "empty") {
    return (
      <EmptyState
        title="本月暂无排名"
        hint="完成项目获得积分后即可登上月榜"
      />
    );
  }
  // Compact snapshot (motif 3): rank + score as the anchor, a mini
  // top-3 underneath — no card, no equal-weight duel with the points.
  return (
    <div className="stat-block">
      <span className="metric-label">本月排名</span>
      <span className="stat-focus stat-focus-rank">
        第 {view.rank}
        <span className="metric-unit"> 名 · {view.score} 分</span>
      </span>
      {view.top.length > 0 ? (
        <ol className="rank-mini">
          {view.top.map((entry) => (
            <li key={entry.rank}>
              <span className="rank-mini-n">#{entry.rank}</span>
              <span className="rank-mini-name">{entry.nickname}</span>
              <span className="rank-mini-score meta-num">{entry.score}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

// --- task discovery preview (deduped vs open claims) -------------------------------

function TasksPreviewSection({
  now,
  claims,
}: {
  now: number;
  claims: MyClaimDto[];
}) {
  const { state, retry } = useSection(
    () => listTasks({ limit: TASKS_PREVIEW_LIMIT }),
    "GET /api/v1/tasks?limit=3",
  );

  return (
    <section className="section" aria-label="最新项目">
      <SectionHeading
        title="最新项目"
        action={
          <Link className="link section-link" href="/tasks">
            查看全部
          </Link>
        }
      />
      {state.status === "loading" ? <SectionCardsSkeleton cards={3} /> : null}
      {state.status === "error" ? (
        <SectionError error={state.error} onRetry={retry} />
      ) : null}
      {state.status === "ready" ? (
        state.data.items.length === 0 ? (
          <EmptyState
            title="暂无可领取的项目"
            hint="老师还没有发布可领取的项目，稍后再来看看"
          />
        ) : (
          <TaskPreviewBody cards={state.data.items} claims={claims} now={now} />
        )
      ) : null}
    </section>
  );
}

function TaskPreviewBody({
  cards,
  claims,
  now,
}: {
  cards: TaskCardDto[];
  claims: MyClaimDto[];
  now: number;
}) {
  // Dedup rides ONLY the ready claims (a loading claims section shows
  // the raw cards rather than a duplicate-free guess).
  const deduped = withoutClaimedTasks(cards, claims);
  if (deduped.length === 0) {
    return (
      <EmptyState
        title="最新项目都在你手上"
        hint="你已领取了最新发布的项目，去协作广场看看其他机会"
      >
        <Link className="link" href="/tasks">
          浏览全部项目
        </Link>
      </EmptyState>
    );
  }
  return (
    <ul className="task-grid">
      {deduped.map((card) => (
        <li key={card.id}>
          <TaskCard card={card} nowMs={now} />
        </li>
      ))}
    </ul>
  );
}

// --- recent notifications preview --------------------------------------------------

function NotificationsPreviewSection() {
  const { state, retry } = useSection(
    () => listNotifications({ limit: NOTIFICATIONS_PREVIEW_LIMIT }),
    "GET /api/v1/notifications?limit=3",
  );

  return (
    <section className="section" aria-label="最近通知">
      <SectionHeading
        title="最近通知"
        action={<CircleArrowLink href="/notifications" label="查看全部通知" />}
      />
      {state.status === "loading" ? <SectionSkeleton lines={3} /> : null}
      {state.status === "error" ? (
        <SectionError error={state.error} onRetry={retry} />
      ) : null}
      {state.status === "ready" ? (
        state.data.items.length === 0 ? (
          <EmptyState title="暂无通知" hint="有新动态会在这里提醒" />
        ) : (
          <ul className="dash-notes">
            {state.data.items.map((item) => (
              <li key={item.id} className="dash-note" data-unread={item.read_at === null}>
                <Link className="dash-note-link" href="/notifications">
                  <span className="dash-note-title">{item.title}</span>
                  <span className="dash-note-time" suppressHydrationWarning>
                    {formatRelativeHint(item.created_at)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </section>
  );
}

/** Poster-collage summary cards: the circular arrow is the section's whole
 * destination (the mockup's grammar), so it carries an explicit aria-label. */
function CircleArrowLink({
  href,
  label,
  ochre = false,
}: {
  href: string;
  label: string;
  ochre?: boolean;
}) {
  return (
    <Link
      className={ochre ? "circle-arrow-btn circle-arrow-btn--ochre" : "circle-arrow-btn"}
      href={href}
      aria-label={label}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    </Link>
  );
}

/** Coarse relative hint for preview rows (the inbox page owns precise formatting). */
function formatRelativeHint(iso: string): string {
  const minutes = Math.round((Date.now() - parseServerInstant(iso)) / 60_000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} 天前`;
  return "更早";
}
