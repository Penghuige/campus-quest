import Link from "next/link";
import { notFound } from "next/navigation";


import { ShellBackdrop } from "@/components/shell/ShellBackdrop";
import { assetPath } from "@/lib/assetPath";
import { WorkspaceFolderTabs } from "@/components/shell/WorkspaceFolderTabs";
import type { SideNavItem } from "@/components/shell/WorkspaceSidebar";
import {
  BellIcon,
  GiftIcon,
  HomeIcon,
  InboxIcon,
  ReviewIcon,
  TasksIcon,
  TrophyIcon,
  UserIcon,
} from "@/components/shell/navIcons";
import { TaskCard } from "@/features/tasks/TaskCard";
import type { TaskCardDto } from "@/features/tasks/api";

/**
 * Dev-only preview of the student dashboard's CONTENT cards inside the
 * real shell chrome (owner request 2026-11-24). Mirrors DashboardView's
 * section grammar exactly so the poster-collage treatment (owner
 * 2026-11-26: strict 海报拼接版 layout) can be reviewed without an
 * authenticated session or a running backend.
 *
 * Fidelity rules (same discipline as dev/hero-preview):
 * - reuses ONLY production classes + the shared TaskCard primitive — no
 *   preview-local styling of product surfaces;
 * - markup mirrors DashboardView's real DOM (home-board / claim tiles /
 *   home-summary / task-grid / dash-notes) and a `.panel` example;
 * - mock TaskCard DTOs are cast (dev-only; this route 404s in prod);
 * - 404s outside development.
 */
const STUDENT_TABS: readonly SideNavItem[] = [
  { href: "/", label: "首页", icon: <HomeIcon /> },
  { href: "/tasks", label: "任务", icon: <TasksIcon /> },
  { href: "/innovation", label: "创新创业", icon: <ReviewIcon /> },
  { href: "/rankings", label: "排行榜", icon: <TrophyIcon /> },
  { href: "/rewards", label: "积分奖励", icon: <GiftIcon /> },
  { href: "/notifications", label: "通知", icon: <InboxIcon /> },
  { href: "/profile", label: "我的", icon: <UserIcon /> },
];

function iso(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

const MOCK_TASKS: TaskCardDto[] = [
  {
    id: "t1",
    title: "校园文创产品用户体验调研",
    rarity: "EPIC",
    base_reward_points: 240,
    assignments_available: 3,
    rating: { average: 4.7, count: 12 },
    deadline_mode: "FIXED",
    fixed_deadline_at: iso(2 * 24 * 3600 * 1000),
    duration_minutes: null,
  } as unknown as TaskCardDto,
  {
    id: "t2",
    title: "图书馆静音区使用习惯访谈",
    rarity: "RARE",
    base_reward_points: 120,
    assignments_available: 8,
    rating: { average: 4.3, count: 5 },
    deadline_mode: "RELATIVE",
    fixed_deadline_at: null,
    duration_minutes: 720,
  } as unknown as TaskCardDto,
  {
    id: "t3",
    title: "食堂餐盘回收率数据采集",
    rarity: "NORMAL",
    base_reward_points: 60,
    assignments_available: 0,
    rating: null,
    deadline_mode: "FIXED",
    fixed_deadline_at: iso(5 * 24 * 3600 * 1000),
    duration_minutes: null,
  } as unknown as TaskCardDto,
];

const NOW = Date.now();

function CircleArrow() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

export default function DevContentPreviewPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return (
    <div className="app-shell" data-shell="workspace">
      <div className="app-body app-body--wash">
        <ShellBackdrop />
        <header className="app-topbar">
          <div className="app-topbar-inner">
            <span className="app-brand">
              <span className="brand-crest" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}>
                  <path d="M12 3L3 7.5L12 12L21 7.5L12 3Z" />
                  <path d="M6 10.5V16.5C6 18.5 8.7 20 12 20C15.3 20 18 18.5 18 16.5V10.5" />
                  <circle cx="12" cy="14" r="1.3" fill="currentColor" />
                </svg>
              </span>
              <span className="brand-text">
                <span className="brand-name">智汇华师</span>
                <span className="brand-sub">SCNU · 校徽认证</span>
              </span>
            </span>
            <div className="app-topbar-actions">
              <span className="topbar-bell">
                <span className="bell-glyph">
                  <BellIcon />
                </span>
              </span>
              <span className="avatar-chip">
                <span aria-hidden>同</span>
              </span>
            </div>
          </div>
        </header>

        <WorkspaceFolderTabs items={STUDENT_TABS} label="主导航" activeHref="/" />

        <main className="app-main">
          <div className="home-poster">
            <header className="page-head">
              <div className="page-head-copy">
                <p className="page-breadcrumb">
                  <span className="crumb-current">首页</span>
                  <span aria-hidden="true">|</span>
                  <span>我的主页</span>
                  <span className="crumb-dot" aria-hidden="true" />
                </p>
                <h1 className="page-title">
                  我的主页 <span className="title-dot" aria-hidden="true">•</span>{" "}
                  <span className="serif">需要处理的</span>
                  <span className="title-group">
                    <em className="italic-accent accent-underline">任务</em>、
                  </span>
                  <br className="title-break" />
                  <span className="serif">积分进度与</span>
                  <em className="italic-accent">排名</em>
                </h1>
                <div className="quick-links">
                  <span className="quick-links-label">本页快捷入口：</span>
                  <Link className="quick-link" href="/tasks">
                    <span className="quick-dot quick-dot--ochre" aria-hidden="true" /> 领取第一个任务
                  </Link>
                  <a className="quick-link" href="#home-hero">
                    <span className="quick-dot quick-dot--cyan" aria-hidden="true" /> 进行中 · 最早截止
                  </a>
                  <a className="quick-link" href="#home-board">
                    <span className="quick-dot quick-dot--green" aria-hidden="true" /> 老师退回修改
                  </a>
                </div>
              </div>
              <div className="collage-photo-frame" aria-hidden="true">
                <span className="tape-strip tape-strip--top" />
                <span className="tape-strip tape-strip--bottom" />
                <div className="collage-photo-mat">
                  {/* eslint-disable-next-line @next/next/no-img-element -- mirrors
                      the homepage's decorative collage crop. */}
                  <img src={assetPath("/home/campus-future.jpg")} alt="" loading="lazy" />
                </div>
              </div>
              <div className="torn-edge-wrap" aria-hidden="true">
                <svg viewBox="0 0 1440 36" preserveAspectRatio="none" fill="none">
                  <path
                    d="M0,18 L32,12 L64,22 L98,10 L132,24 L170,13 L210,21 L248,9 L286,23 L328,14 L365,20 L405,11 L445,24 L488,12 L528,19 L570,8 L612,23 L654,13 L695,21 L738,10 L780,22 L822,12 L864,24 L905,11 L948,20 L990,9 L1034,23 L1076,13 L1118,21 L1160,11 L1202,24 L1245,12 L1288,20 L1330,10 L1372,22 L1410,14 L1440,18 L1440,36 L0,36 Z"
                    fill="#FAF8F3"
                  />
                </svg>
              </div>
            </header>

            {/* poster task board: hero + every claim in one 12-col grid */}
            <section className="home-board-section" aria-label="我的任务">
              <div className="board-head">
                <span className="board-eyebrow">FEATURED TASKS</span>
                <span className="board-dot" aria-hidden="true" />
                <span className="board-count">我的任务 · 共 3 项待办与引导</span>
              </div>
              <div className="home-board" id="home-board">
                <section className="poster-tile step-one" id="card-step-1" aria-label="领取第一个任务">
                  <span className="poster-ribbon" aria-hidden="true">
                    STEP 01 • 领取任务 • STEP 01
                  </span>
                  <span className="poster-watermark" aria-hidden="true">
                    01
                  </span>
                  <span className="vertical-label" aria-hidden="true">
                    • GET STARTED
                  </span>
                  <div className="step-one-inner">
                    <div className="step-one-copy">
                      <span className="step-one-badge">① 领取任务</span>
                      <h2 className="step-one-title">
                        领取第一个任务，<em>开始攒积分</em>
                      </h2>
                      <p className="step-one-sub">完成任务获得积分，兑换你想要的奖励</p>
                    </div>
                    <Link className="step-one-cta" href="/tasks">
                      浏览任务
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
                        <path d="M5 12h14M13 6l6 6-6 6" />
                      </svg>
                    </Link>
                  </div>
                </section>

                <section className="hero poster-tile" id="home-hero" data-variant="active" aria-label="当前最重要">
                  <span className="poster-ribbon" aria-hidden="true">
                    IN PROGRESS • 进行中
                  </span>
                  <span className="poster-watermark" aria-hidden="true">
                    进行
                  </span>
                  <span className="vertical-label" aria-hidden="true">
                    IN PROGRESS
                  </span>
                  <p className="hero-eyebrow">进行中 · 最早截止</p>
                  <h2 className="hero-title">校园文创产品用户体验调研</h2>
                  <div className="hero-row">
                    <p className="hero-line">截止 2 天后 18:00</p>
                    <p className="hero-line">
                      <span className="mini-rail" aria-hidden="true">
                        <span className="mini-rail-seg" data-state="done" />
                        <span className="mini-rail-seg" data-state="done" />
                        <span className="mini-rail-seg" data-state="current" />
                        <span className="mini-rail-seg" />
                      </span>
                      当前步骤：提交成果
                    </p>
                  </div>
                  <Link className="btn btn-primary hero-cta" href="/tasks">
                    继续提交
                  </Link>
                </section>

                {/* revision claim */}
                <Link className="claim-row-link" href="/claims/1">
                  <div className="claim-row poster-tile" data-tone="warning" data-variant="revision">
                    <span className="poster-ribbon" aria-hidden="true">
                      REVISION NEEDED • 老师退回
                    </span>
                    <span className="poster-watermark" aria-hidden="true">
                      退回
                    </span>
                    <span className="vertical-label" aria-hidden="true">
                      RETURNED
                    </span>
                    <span className="claim-node" aria-hidden="true" />
                    <div className="claim-row-main">
                      <div className="claim-row-top">
                        <span className="badge badge-warning">需修改</span>
                        <span className="claim-title">校园文创产品用户体验调研</span>
                      </div>
                      <p className="claim-deadline">老师已退回修改，奖励档位已保留</p>
                      <p className="claim-steps">
                        <span className="mini-rail" aria-hidden="true">
                          <span className="mini-rail-seg" data-state="done" />
                          <span className="mini-rail-seg" data-state="done" />
                          <span className="mini-rail-seg" data-state="current" />
                          <span className="mini-rail-seg" />
                        </span>
                        当前步骤：修改后重新提交
                      </p>
                      <div className="claim-foot">
                        <span className="claim-reward">批注：请补充 2 份访谈样本</span>
                        <span className="claim-cta">
                          去修改提交
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden="true">
                            <path d="M5 12h14M13 6l6 6-6 6" />
                          </svg>
                        </span>
                      </div>
                    </div>
                  </div>
                </Link>

                {/* active claim */}
                <Link className="claim-row-link" href="/claims/2">
                  <div className="claim-row poster-tile" data-tone="info" data-variant="active">
                    <span className="poster-ribbon" aria-hidden="true">
                      IN PROGRESS • 进行中
                    </span>
                    <span className="poster-watermark" aria-hidden="true">
                      进行
                    </span>
                    <span className="vertical-label" aria-hidden="true">
                      IN PROGRESS
                    </span>
                    <span className="claim-node" aria-hidden="true" />
                    <div className="claim-row-main">
                      <div className="claim-row-top">
                        <span className="badge badge-info">待提交</span>
                        <span className="claim-title">图书馆静音区使用习惯访谈</span>
                      </div>
                      <p className="claim-deadline">截止 3 天后 20:00</p>
                      <p className="claim-steps">
                        <span className="mini-rail" aria-hidden="true">
                          <span className="mini-rail-seg" data-state="done" />
                          <span className="mini-rail-seg" data-state="current" />
                          <span className="mini-rail-seg" />
                          <span className="mini-rail-seg" />
                        </span>
                        当前步骤：提交成果
                      </p>
                      <div className="claim-foot">
                        <span className="claim-reward">预计奖励 +120 积分</span>
                        <span className="claim-cta">
                          继续提交
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden="true">
                            <path d="M5 12h14M13 6l6 6-6 6" />
                          </svg>
                        </span>
                      </div>
                    </div>
                  </div>
                </Link>

                {/* completed claim */}
                <Link className="claim-row-link" href="/claims/3">
                  <div className="claim-row poster-tile" data-tone="success" data-variant="done">
                    <span className="poster-ribbon" aria-hidden="true">
                      COMPLETED • 已完成
                    </span>
                    <span className="poster-watermark" aria-hidden="true">
                      完成
                    </span>
                    <span className="vertical-label" aria-hidden="true">
                      COMPLETED
                    </span>
                    <span className="claim-node" aria-hidden="true" />
                    <div className="claim-row-main">
                      <div className="claim-row-top">
                        <span className="badge badge-success">已完成</span>
                        <span className="claim-title">食堂餐盘回收率数据采集</span>
                      </div>
                      <p className="claim-deadline">已发放 60 积分</p>
                      <div className="claim-foot">
                        <span className="claim-reward">预计奖励 +60 积分</span>
                        <span className="claim-cta">
                          查看详情
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden="true">
                            <path d="M5 12h14M13 6l6 6-6 6" />
                          </svg>
                        </span>
                      </div>
                    </div>
                  </div>
                </Link>
              </div>
            </section>

            {/* glass summary strip: points / rank / notifications */}
            <div className="dash-band home-summary" id="home-summary">
              <section className="section" aria-label="积分与奖励">
                <div className="section-head">
                  <h3 className="section-title">积分与奖励</h3>
                  <Link className="circle-arrow-btn" href="/rewards" aria-label="查看积分奖励">
                    <CircleArrow />
                  </Link>
                </div>
                <div className="stat-block">
                  <span className="metric-label">可用积分</span>
                  <span className="stat-focus">1,280</span>
                  <span className="metric-label stat-sub-label">累计获得 3,640</span>
                  <div className="goal-rail-block">
                    <div
                      className="goal-rail"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={1500}
                      aria-valuenow={1280}
                      aria-label="距离兑换「校园笔记本」的进度"
                    >
                      <div className="goal-rail-fill" style={{ width: "85%" }} />
                      <span className="goal-rail-node" data-reached="false" aria-hidden="true" />
                    </div>
                    <p className="progress-note">距兑换「校园笔记本」还差 220 积分</p>
                  </div>
                </div>
              </section>

              <section className="section" aria-label="本月排名">
                <div className="section-head">
                  <h3 className="section-title">本月排名</h3>
                  <Link className="circle-arrow-btn circle-arrow-btn--ochre" href="/rankings" aria-label="查看排行榜">
                    <CircleArrow />
                  </Link>
                </div>
                <div className="stat-block">
                  <span className="metric-label">本月排名</span>
                  <span className="stat-focus stat-focus-rank">
                    第 12<span className="metric-unit"> 名 · 1,280 分</span>
                  </span>
                  <ol className="rank-mini">
                    <li>
                      <span className="rank-mini-n">#1</span>
                      <span className="rank-mini-name">林同学</span>
                      <span className="rank-mini-score meta-num">2,980</span>
                    </li>
                    <li>
                      <span className="rank-mini-n">#2</span>
                      <span className="rank-mini-name">陈同学</span>
                      <span className="rank-mini-score meta-num">2,540</span>
                    </li>
                    <li>
                      <span className="rank-mini-n">#3</span>
                      <span className="rank-mini-name">赵同学</span>
                      <span className="rank-mini-score meta-num">2,110</span>
                    </li>
                  </ol>
                </div>
              </section>

              <section className="section" aria-label="最近通知">
                <div className="section-head">
                  <h3 className="section-title">最近通知</h3>
                  <Link className="circle-arrow-btn" href="/notifications" aria-label="查看全部通知">
                    <CircleArrow />
                  </Link>
                </div>
                <ul className="dash-notes">
                  <li className="dash-note" data-unread="true">
                    <Link className="dash-note-link" href="/notifications">
                      <span className="dash-note-title">你的提交已通过审核，积分已发放</span>
                      <span className="dash-note-time">10 分钟前</span>
                    </Link>
                  </li>
                  <li className="dash-note" data-unread="true">
                    <Link className="dash-note-link" href="/notifications">
                      <span className="dash-note-title">老师退回了「校园文创调研」，请修改后重新提交</span>
                      <span className="dash-note-time">1 小时前</span>
                    </Link>
                  </li>
                  <li className="dash-note" data-unread={undefined}>
                    <Link className="dash-note-link" href="/notifications">
                      <span className="dash-note-title">新任务「图书馆静音区访谈」已发布</span>
                      <span className="dash-note-time">昨天</span>
                    </Link>
                  </li>
                </ul>
              </section>
            </div>

            {/* latest tasks — section wrapping a task-grid (the discrete cards) */}
            <section className="section" aria-label="最新任务">
              <div className="section-head">
                <h3 className="section-title">最新任务</h3>
                <Link className="link section-link" href="/tasks">
                  查看全部
                </Link>
              </div>
              <ul className="task-grid">
                {MOCK_TASKS.map((card) => (
                  <li key={card.id}>
                    <TaskCard card={card} nowMs={NOW} />
                  </li>
                ))}
              </ul>
            </section>

            {/* a `.panel` surface (rankings / rewards pattern) */}
            <section className="section" aria-label="兑换奖励示例">
              <div className="section-head">
                <h3 className="section-title">兑换奖励（.panel 示例）</h3>
              </div>
              <div className="panel">
                <p style={{ margin: 0 }}>这是一个 .panel 表面，用于核对排名/奖励页的卡片化效果。</p>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
