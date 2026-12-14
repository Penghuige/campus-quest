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
import type { ReactNode } from "react";

import { SectionError } from "@/components/ui/sectionStates";
import { BottomNav } from "@/components/shell/BottomNav";
import { BrandLockup } from "@/components/shell/BrandLockup";
import { PosterWaitFrame } from "@/components/shell/PosterWaitFrame";
import { ShellBackdrop } from "@/components/shell/ShellBackdrop";
import { SwitchAccountButton } from "@/components/shell/SwitchAccountButton";
import { WorkspaceFolderTabs } from "@/components/shell/WorkspaceFolderTabs";
import { PRIMARY_NAV } from "@/components/shell/primaryNav";
import { FolderIcon, ReviewIcon, SlotsIcon, TrophyIcon, UserIcon } from "@/components/shell/navIcons";
import { nicknameInitial } from "@/components/shell/nicknameInitial";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { useSession } from "@/features/auth/session";
import { getAuthEpoch } from "@/lib/accessToken";

/* The innovation navigation contract: five live destinations (batch 2
 * opened 项目库, batch 3 校内成果, batch 4 正在招募, and the 导师库 demo
 * joins them). */
const INNOVATION_NAV = [
  { href: "/innovation/talents", label: "人才库", icon: <SlotsIcon width="20" height="20" strokeWidth="1.8" /> },
  { href: "/innovation/mentors", label: "导师库", icon: <UserIcon width="20" height="20" strokeWidth="1.8" /> },
  { href: "/innovation/projects", label: "项目库", icon: <FolderIcon /> },
  { href: "/innovation/achievements", label: "校内成果", icon: <TrophyIcon /> },
  { href: "/innovation/recruitments", label: "正在招募", icon: <ReviewIcon /> },
] as const;

export function InnovationShell({ children }: { children: ReactNode }) {
  const { state, refresh } = useSession();
  // The group rides the homepage poster theme, but `.home-poster` only mounts
  // once the session answers. Flag the pre-resolve frames so they paint the
  // same paper/mint chrome instead of flashing the retired blue tabbar.
  const posterWait = state.status === "loading" || state.status === "error";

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
        {/* Owner 2026-11-28: entering 创新创业 keeps the first-level
         * strip in place; the four sections are the page's vertical
         * sub-navigation inside the white area. */}
        <WorkspaceFolderTabs items={PRIMARY_NAV} label="主导航" />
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
       * four section entries ride the shared bottom bar there with the
       * homepage bar's exact chrome (owner 2026-11-27). Desktop keeps
       * the strip; the bar never renders. */}
      <BottomNav
        items={INNOVATION_NAV}
        label="双创板块"
      />
    </div>
  );
}
