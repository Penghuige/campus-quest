import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { ShellBackdrop } from "@/components/shell/ShellBackdrop";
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

/**
 * Dev-only preview of the student dashboard's next-action hero inside
 * its real shell chrome (owner request 2026-11-24): the horizontal
 * folder-tab navigation sits above the three hero states, so the hero
 * can be reviewed in context without an authenticated session.
 *
 * Fidelity rules (same discipline as dev/shell-preview):
 * - reuses ONLY production classes + the shared WorkspaceFolderTabs
 *   primitive — no preview-local styling of product surfaces;
 * - copy mirrors DashboardView's HeroSection exactly;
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

function HeroFrame({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div style={{ display: "grid", gap: "0.5rem" }}>
      <p
        style={{
          margin: 0,
          fontSize: "0.8rem",
          color: "var(--subtle-foreground)",
        }}
      >
        {caption}
      </p>
      {children}
    </div>
  );
}

export default function DevHeroPreviewPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return (
    <div className="app-shell" data-shell="workspace">
      <div className="app-body app-body--wash">
        <ShellBackdrop />
        <header className="app-topbar">
          <div className="app-topbar-inner">
            <span className="app-brand">智汇华师</span>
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
          <header className="page-head">
            <h1 className="page-title">我的主页</h1>
            <p className="page-subtitle">需要处理的任务、积分进度与排名</p>
          </header>

          <HeroFrame caption="">
            <section className="hero" aria-label="当前最重要">
              <p className="hero-eyebrow hero-eyebrow--guidance hero-eyebrow--with-badge">
                <span className="hero-eyebrow-badge">①</span>领取任务
              </p>
              <h2 className="hero-title">领取第一个任务，开始攒积分</h2>
              <p className="hero-line">完成任务获得积分，兑换你想要的奖励</p>
              <Link className="btn btn-primary hero-cta hero-cta--guidance" href="/tasks">
                浏览任务
              </Link>
            </section>
          </HeroFrame>

          <HeroFrame caption="">
            <section className="hero" aria-label="当前最重要">
              <p className="hero-eyebrow hero-eyebrow--with-badge">
                <span className="hero-eyebrow-badge">②</span>进行中 · 最早截止
              </p>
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
          </HeroFrame>

          <HeroFrame caption="">
            <section className="hero" aria-label="当前最重要">
              <p className="hero-eyebrow hero-eyebrow--with-badge">
                <span className="hero-eyebrow-badge">③</span>老师退回
              </p>
              <h2 className="hero-title">校园文创产品用户体验调研</h2>
              <div className="hero-row">
                <p className="hero-line">
                  <span className="mini-rail" aria-hidden="true">
                    <span className="mini-rail-seg" data-state="done" />
                    <span className="mini-rail-seg" data-state="done" />
                    <span className="mini-rail-seg" data-state="current" />
                    <span className="mini-rail-seg" />
                  </span>
                  当前步骤：修改后重新提交
                </p>
              </div>
              <Link className="btn btn-primary hero-cta" href="/tasks">
                去修改提交
              </Link>
            </section>
          </HeroFrame>
        </main>
      </div>
    </div>
  );
}
