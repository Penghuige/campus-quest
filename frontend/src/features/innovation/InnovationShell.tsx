"use client";
/**
 * The innovation module's campus shell (batch 1 — plan
 * 2026-10-24-innovation-talent-merge-batch1 Task 9): the minimal
 * section shell for the (campus) route group.
 *
 * Browsing is open to every ACTIVE in-school identity (the backend's
 * `Viewer` guard is the authority); the shell only mirrors it — loading
 * and session-outage keep the workspace geometry, an anonymous visitor
 * gets the login pointer instead of a page of 401ing sections (design
 * §10), and a non-ACTIVE account gets the honest permission line.
 *
 * The rail is the shared WorkspaceSidebar (the same primitive Student/
 * Teacher/Admin shells ride) carrying the innovation navigation: 人才库
 * and 项目库 are live (batch 2), 校内成果 is live (batch 3), and 正在招募
 * is live now that batch 4 lands — all four destinations are real links.
 *
 * This file is the ONLY client boundary of the group (patterns §2);
 * pages inside stay Server Components that mount their own data
 * islands.
 */
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { SectionError } from "@/components/ui/sectionStates";
import { BottomNav } from "@/components/shell/BottomNav";
import { BrandLockup } from "@/components/shell/BrandLockup";
import { PosterWaitFrame } from "@/components/shell/PosterWaitFrame";
import { ShellBackdrop } from "@/components/shell/ShellBackdrop";
import { SwitchAccountButton } from "@/components/shell/SwitchAccountButton";
import { WorkspaceFolderTabs } from "@/components/shell/WorkspaceFolderTabs";
import { PRIMARY_NAV } from "@/components/shell/primaryNav";
import { nicknameInitial } from "@/components/shell/nicknameInitial";
import { NotificationBell } from "@/components/shell/NotificationBell";
import { useSession } from "@/lib/session";
import { getAuthEpoch } from "@/lib/accessToken";

import { INNOVATION_SECTIONS } from "./InnovationNavigation";
import { WorkspaceExitLink } from "./WorkspaceExitLink";

/* The innovation navigation contract: the same five destinations the hub
 * directory exposes, in the same order. */
const INNOVATION_NAV = INNOVATION_SECTIONS.map(({ href, label, icon }) => ({
  href,
  label,
  icon,
}));

export function InnovationShell({ children }: { children: ReactNode }) {
  const { state, refresh } = useSession();
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  // The group rides the homepage poster theme, but `.home-poster` only mounts
  // once the session answers. Flag the pre-resolve frames so they paint the
  // same paper/mint chrome instead of flashing the retired blue tabbar.
  const posterWait = state.status === "loading" || state.status === "error";
  const activeIdentity =
    state.status === "authenticated" && state.me.status === "ACTIVE";

  return (
    <div className="app-shell" data-shell="campus-innovation">
      <div
        className="app-body app-body--wash"
        data-poster-wait={posterWait ? "true" : undefined}
      >
        <ShellBackdrop />
        <header className="app-topbar">
          <div className="app-topbar-inner">
            <BrandLockup href="/" />
            <div className="app-topbar-actions">
              {state.status === "authenticated" ? (
                <>
                  <SwitchAccountButton />
                  <NotificationBell />
                  <Link
                    className="avatar-chip"
                    href="/profile"
                    aria-label="我的账户"
                    title="我的账户"
                  >
                    <span aria-hidden="true">{nicknameInitial(state.me.nickname)}</span>
                  </Link>
                </>
              ) : null}
            </div>
          </div>
        </header>
        {/* Entering 创新创业 keeps the shared first-level strip in place;
         * the hub directory and narrow bottom bar list the same five
         * section destinations. */}
        <WorkspaceFolderTabs items={PRIMARY_NAV} label="主导航" />
        {/* Narrow band: the top strip is hidden, so keep an explicit
         * workspace exit beside the five-section bottom bar. Desktop
         * already has 首页 in the shared strip. */}
        {state.status === "authenticated" ? (
          <nav className="innovation-mobile-bar" aria-label="返回工作台">
            <WorkspaceExitLink className="innovation-mobile-exit" />
          </nav>
        ) : null}
        {activeIdentity && !noticeDismissed ? (
          <aside className="innovation-demo-notice" aria-label="演示阶段说明">
            <p>演示阶段：使用预置账号，部分演示资料为模拟内容；学校统一身份认证尚未接入。</p>
            <button
              type="button"
              className="innovation-demo-dismiss"
              aria-label="关闭演示阶段说明"
              onClick={() => setNoticeDismissed(true)}
            >
              关闭
            </button>
          </aside>
        ) : null}
        <main className="app-main" aria-busy={state.status === "loading" ? "true" : undefined}>
          {state.status === "loading" ? (
            <div role="status" aria-label="正在读取校内身份">
              <PosterWaitFrame />
            </div>
          ) : state.status === "error" ? (
            <SectionError error={state.error} onRetry={refresh} />
          ) : state.status === "anonymous" ? (
            <p className="alert" role="alert">
              请先
              <Link href="/login">登录校内账号</Link>
              后浏览双创内容。
            </p>
          ) : state.me.status !== "ACTIVE" ? (
            <p className="alert alert-warning" role="alert">
              当前账号状态不允许浏览校内双创内容。
            </p>
          ) : (
            <div key={`${state.me.id}:${getAuthEpoch()}`}>{children}</div>
          )}
        </main>
      </div>
      {/* Narrow band: the folder-tab strip is hidden below 40rem, so the
       * five section entries ride the shared bottom bar there with the
       * homepage bar's exact chrome (owner 2026-11-27). Desktop keeps
       * the strip; the bar never renders. */}
      <BottomNav
        items={INNOVATION_NAV}
        label="双创板块导航"
      />
    </div>
  );
}
