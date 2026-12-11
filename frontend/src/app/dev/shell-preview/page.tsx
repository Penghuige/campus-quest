/**
 * Dev-only desktop-shell preview (owner direction 2026-11-23): renders the
 * student / teacher / innovation desktop chrome with the new horizontal
 * folder-tab navigation, so the folder-tab look can be reviewed without an
 * authenticated session (the backend stack is not always up locally).
 *
 * Fidelity rules (same discipline as dev/gallery):
 * - composes ONLY existing global classes (globals.css) and the shared
 *   WorkspaceFolderTabs primitive — no preview-local styling exists;
 * - the tab items mirror the real shells' contracts exactly, so this page
 *   is pixel-identical to the logged-in main page's chrome;
 * - `activeHref` forces the active tab so the raised keyline state is
 *   visible on a route that is not one of the nav destinations.
 *
 * Production gate: 404s outside development (mirrors dev/gallery) — the
 * route bakes a not-found page at build time, so nothing ships.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { BottomNav } from "@/components/shell/BottomNav";
import { ShellBackdrop } from "@/components/shell/ShellBackdrop";
import { WorkspaceFolderTabs } from "@/components/shell/WorkspaceFolderTabs";
import {
  WorkspaceSidebar,
  type SideNavItem,
} from "@/components/shell/WorkspaceSidebar";
import {
  BellIcon,
  GiftIcon,
  HomeIcon,
  InboxIcon,
  ReviewIcon,
  SlotsIcon,
  TasksIcon,
  TrophyIcon,
  UserIcon,
} from "@/components/shell/navIcons";

const STUDENT_TABS: readonly SideNavItem[] = [
  { href: "/", label: "首页", icon: <HomeIcon /> },
  { href: "/tasks", label: "任务", icon: <TasksIcon /> },
  { href: "/innovation", label: "创新创业", icon: <ReviewIcon /> },
  { href: "/rankings", label: "排行榜", icon: <TrophyIcon /> },
  { href: "/rewards", label: "积分奖励", icon: <GiftIcon /> },
  { href: "/notifications", label: "通知", icon: <InboxIcon /> },
  { href: "/profile", label: "我的", icon: <UserIcon /> },
];

const TEACHER_TABS: readonly SideNavItem[] = [
  { href: "/teacher/reviews", label: "审核队列", icon: <ReviewIcon /> },
  { href: "/teacher/tasks", label: "项目管理", icon: <TasksIcon /> },
  { href: "/teacher/profile", label: "个人信息", icon: <UserIcon /> },
];

const INNOVATION_TABS: readonly SideNavItem[] = [
  {
    href: "/innovation/talents",
    label: "人才库",
    icon: <SlotsIcon width="20" height="20" strokeWidth="1.8" />,
  },
  { href: "/innovation/projects", label: "项目库", icon: <TasksIcon /> },
  { href: "/innovation/achievements", label: "校内成果", icon: <TrophyIcon /> },
  { href: "/innovation/recruitments", label: "正在招募", icon: <ReviewIcon /> },
];

const ADMIN_ITEMS: readonly SideNavItem[] = [
  { href: "/admin", label: "概览", icon: <TasksIcon /> },
  { href: "/admin/users", label: "用户与账户", icon: <UserIcon /> },
  { href: "/admin/platforms", label: "平台管理", icon: <TasksIcon /> },
  { href: "/admin/rewards", label: "奖励目录", icon: <GiftIcon /> },
  { href: "/admin/redemptions", label: "兑换审核", icon: <ReviewIcon /> },
  { href: "/admin/audit", label: "审计日志", icon: <InboxIcon /> },
];

/** Card samples mirroring the real `.section` / `.panel` / `.metric`
 * markup, so the comparison shows the card base (surface, radius,
 * shadow), not a preview-only imitation. */
function PreviewCards({ withPanel = true }: { withPanel?: boolean }) {
  return (
    <>
      <section className="section" aria-label="卡片样式预览">
        <div className="section-head">
          <h2 className="section-title">今日运营</h2>
        </div>
        <div className="metric-row">
          <div className="metric">
            <span className="metric-label">待审提交</span>
            <span className="metric-value">7</span>
          </div>
          <div className="metric">
            <span className="metric-label">待审兑换</span>
            <span className="metric-value">3</span>
          </div>
          <div className="metric">
            <span className="metric-label">今日活跃用户</span>
            <span className="metric-value">128</span>
          </div>
        </div>
      </section>
      {withPanel ? (
        <section className="section" aria-label="面板样式预览">
          <div className="section-head">
            <h2 className="section-title">审核队列</h2>
          </div>
          <div className="panel">
            <p>卡片内的面板内容，用于对比圆角、描边与投影。</p>
          </div>
        </section>
      ) : null}
    </>
  );
}

function PreviewShell({
  caption,
  tabs,
  label,
  activeHref,
  actions,
  title,
  wash = false,
  backdrop = false,
  bottomNav = false,
  children,
}: {
  caption: string;
  tabs: readonly SideNavItem[];
  label: string;
  activeHref: string;
  actions: ReactNode;
  title: string;
  wash?: boolean;
  /** Corner bubbles + waves (the shared ShellBackdrop); student, teacher
   * and innovation shells all mount it. */
  backdrop?: boolean;
  /** The student narrow-band bar (fixed, < 40rem only) — rendered as the
   * real shell does, as a sibling of `.app-body`. */
  bottomNav?: boolean;
  children?: ReactNode;
}) {
  return (
    <div style={{ marginBlockEnd: "3.5rem" }}>
      <p
        style={{
          margin: "0 0 0.5rem",
          fontSize: "0.8rem",
          color: "var(--subtle-foreground)",
        }}
      >
        {caption}
      </p>
      <div className="app-shell" data-shell="workspace">
        <div className={wash ? "app-body app-body--wash" : "app-body"}>
          {backdrop ? <ShellBackdrop /> : null}
          <header className="app-topbar">
            <div className="app-topbar-inner">
              <span className="app-brand">智汇华师</span>
              <div className="app-topbar-actions">{actions}</div>
            </div>
          </header>
          <WorkspaceFolderTabs items={tabs} label={label} activeHref={activeHref} />
          <main className="app-main">
            <header className="page-head">
              <h1 className="page-title">{title}</h1>
            </header>
            {children ?? (
              <p className="page-subtitle">
                内容区预览（登录后此处渲染真实页面内容）。
              </p>
            )}
          </main>
        </div>
        {bottomNav ? <BottomNav items={STUDENT_TABS.slice(0, 5)} /> : null}
      </div>
    </div>
  );
}

export default function DevShellPreviewPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  return (
    <div style={{ maxWidth: "72rem", marginInline: "auto", paddingBlock: "2rem" }}>
      <header className="page-head">
        <h1 className="page-title">桌面 Shell · 文件夹标签预览</h1>
        <p className="page-subtitle">
          开发态预览：教师工作台已套用学生端的卡通主题色（三段渐变背景 +
          蓝色文件夹标签 + 白卡柔蓝投影），管理后台保持原有样式。仅开发环境可见，生产环境返回 404。
        </p>
      </header>

      <PreviewShell
        caption="学生工作台 · 首页（主页面）"
        tabs={STUDENT_TABS}
        label="主导航"
        activeHref="/"
        title="首页"
        wash
        backdrop
        bottomNav
        actions={
          <>
            <span className="topbar-bell">
              <span className="bell-glyph">
                <BellIcon />
              </span>
            </span>
            <span className="avatar-chip">
              <span aria-hidden>同</span>
            </span>
          </>
        }
      />

      <PreviewShell
        caption="学生工作台 · 任务（活动标签切换到「任务」）"
        tabs={STUDENT_TABS}
        label="主导航"
        activeHref="/tasks"
        title="任务"
        wash
        backdrop
        actions={
          <>
            <span className="topbar-bell">
              <span className="bell-glyph">
                <BellIcon />
              </span>
            </span>
            <span className="avatar-chip">
              <span aria-hidden>同</span>
            </span>
          </>
        }
      />

      <PreviewShell
        caption="教师工作台 · 审核队列（已套用主题色）"
        tabs={TEACHER_TABS}
        label="教师工作台导航"
        activeHref="/teacher/reviews"
        title="审核队列"
        wash
        backdrop
        actions={
          <span className="app-user" title="王老师">
            <span className="app-user-name">王老师</span>
            <span className="staff-role-tag">教师</span>
          </span>
        }
      >
        <PreviewCards />
      </PreviewShell>

      <div style={{ marginBlockEnd: "3.5rem" }}>
        <p
          style={{
            margin: "0 0 0.5rem",
            fontSize: "0.8rem",
            color: "var(--subtle-foreground)",
          }}
        >
          管理后台 · 概览（保持原样式，不套主题色）
        </p>
        <div className="app-shell" data-shell="workspace">
          <WorkspaceSidebar
            brand={{ href: "/admin", label: "智汇华师" }}
            groups={[{ label: "管理后台", items: ADMIN_ITEMS }]}
          />
          <div className="app-body">
            <header className="app-topbar">
              <div className="app-topbar-inner">
                <span className="app-brand">智汇华师</span>
                <nav className="app-nav" aria-label="管理后台导航">
                  {ADMIN_ITEMS.map((item) => (
                    <Link key={item.href} href={item.href}>
                      {item.label}
                    </Link>
                  ))}
                </nav>
                <div className="app-topbar-actions">
                  <span className="app-user" title="管理员">
                    <span className="app-user-name">管理员</span>
                    <span className="staff-role-tag">管理员</span>
                  </span>
                </div>
              </div>
            </header>
            <main className="app-main">
              <header className="page-head">
                <h1 className="page-title">概览</h1>
              </header>
              <PreviewCards />
            </main>
          </div>
        </div>
      </div>

      <PreviewShell
        caption="创新创业 · 人才库（已套用主题色）"
        tabs={INNOVATION_TABS}
        label="创新创业导航"
        activeHref="/innovation/talents"
        title="人才库"
        wash
        backdrop
        actions={
          <Link className="section-link" href="/">
            返回工作台
          </Link>
        }
      >
        <PreviewCards />
      </PreviewShell>
    </div>
  );
}
