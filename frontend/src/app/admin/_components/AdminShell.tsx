"use client";
/**
 * Staff shell for the /admin workspace (design §8 Admin; patterns §2 —
 * the TeacherShell precedent).
 *
 * The session gate reuses the shared `useSession` cache with an
 * ADMIN-only rule (`adminWorkspaceGate`): `kind: "admin"` is the sole
 * branch that mounts the seven admin pages, so a TEACHER or STUDENT
 * session renders ONLY the permission guidance — zero admin API calls
 * fire (the plan's step-1 privilege test; the backend's
 * `require_admin_actor` stays the authority, this gate is the
 * no-wasted-requests mirror). Anonymous visitors get the staff-login
 * CTA; ACTIVE-account enforcement stays server-side (TOTP 2FA is disabled).
 *
 * The nav lists the operational pages (users/invitations/platforms/
 * innovation operations/owner qualifications/mentor applications/
 * rewards/redemptions/audit/system). The registration-approval entry is
 * retired: new registrations auto-activate, and the legacy route renders
 * a calm notice pointing at user management. The anonymous-reveal entry
 * deliberately does NOT live here — it hangs off the teacher
 * workspace's community moderation context where the comment rows are.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { SectionError } from "@/components/ui/sectionStates";
import { StaffLogoutButton } from "@/components/shell/StaffLogoutButton";
import { SwitchAccountButton } from "@/components/shell/SwitchAccountButton";
import { ShellBackdrop } from "@/components/shell/ShellBackdrop";
import { StaffMenuSheet } from "@/components/shell/StaffMenuSheet";
import { navItemActive, WorkspaceSidebar } from "@/components/shell/WorkspaceSidebar";
import { StaffShellSkeleton } from "@/components/shell/StaffShellSkeleton";
import {
  GiftIcon,
  InboxIcon,
  ReviewIcon,
  TasksIcon,
  UserIcon,
} from "@/components/shell/navIcons";
import { useSession } from "@/lib/session";
import { NicknameNudge } from "@/features/auth/NicknameNudge";
import { adminWorkspaceGate } from "@/lib/workspace";
import { Button } from "@/components/ui/button";

const NAV_ITEMS = [
  // Wave 2a (spec §4.1): the dashboard IS the /admin root — the exact
  // anchor below keeps startsWith from marking every child page active.
  { href: "/admin", label: "概览", icon: <TasksIcon /> },
  { href: "/admin/users", label: "用户与账户", icon: <UserIcon /> },
  { href: "/admin/invitations", label: "员工邀请", icon: <InboxIcon /> },
  { href: "/admin/platforms", label: "平台管理", icon: <TasksIcon /> },
  // Innovation batch 2: the two owner-side administration pages.
  { href: "/admin/innovation-operations", label: "双创运营授权", icon: <UserIcon /> },
  { href: "/admin/owner-qualifications", label: "负责人资格", icon: <UserIcon /> },
  // Innovation batch 5: teacher mentor certification decisions.
  { href: "/admin/mentor-applications", label: "导师认定", icon: <ReviewIcon /> },
  { href: "/admin/rewards", label: "奖励目录", icon: <GiftIcon /> },
  { href: "/admin/redemptions", label: "兑换审核", icon: <ReviewIcon /> },
  { href: "/admin/audit", label: "审计日志", icon: <InboxIcon /> },
  { href: "/admin/system", label: "系统设置", icon: <TasksIcon /> },
] as const;

const SIDEBAR_GROUPS = [{ label: "管理后台", items: NAV_ITEMS }] as const;

export function AdminShell({ children }: { children: ReactNode }) {
  const { state, refresh } = useSession();
  const pathname = usePathname();

  if (state.status === "loading") {
    // PATH IS GEOMETRY (owner feedback 2026-10-15): the /admin group
    // renders its own workspace shape from the first frame — no
    // white-bar topbar, no cross-shape repaint when the session lands.
    return (
      <StaffShellSkeleton
        brandHref="/admin/users"
        navLabel="管理后台导航"
        navItems={NAV_ITEMS}
        sidebarGroupLabel="管理后台"
        /* Theme unification (owner 2026-12-01): the loading frame holds
         * the SAME royal-blue rail + wash ground as the settled shell —
         * a refresh never flashes the old ink rail. */
        theme="admin"
      />
    );
  }

  if (state.status === "anonymous") {
    return (
      <div className="app-shell">
        <main className="auth-shell">
          <div className="auth-card">
            <div className="auth-head">
              <h1 className="auth-title">管理后台</h1>
              <p className="auth-subtitle">运营管理需要管理员账号登录</p>
            </div>
            <Button asChild variant="primary" block>
            <Link href="/login">前往员工登录</Link>
          </Button>
            <p className="auth-alt-action">
              <Link className="link" href="/login">
                返回学生入口
              </Link>
            </p>
          </div>
        </main>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="app-shell">
        <div className="app-topbar">
          <div className="app-topbar-inner">
            <span className="app-brand">智汇华师</span>
          </div>
        </div>
        <main className="app-main">
          <SectionError error={state.error} onRetry={refresh} retryLabel="重新加载" />
        </main>
      </div>
    );
  }

  // Role gate: the admin workspace mounts ONLY for ADMIN; TEACHER and
  // STUDENT sessions get permission guidance (design §10) — never the
  // pages, so no admin data request can fire from a non-admin session.
  const gate = adminWorkspaceGate(state.me.role);
  if (gate.kind !== "admin") {
    const isTeacher = gate.kind === "staff-guidance";
    return (
      <div className="app-shell">
        <div className="app-topbar">
          <div className="app-topbar-inner">
            <span className="app-brand">智汇华师</span>
          </div>
        </div>
        <main className="app-main">
          <div className="alert alert-error" role="alert">
            <p>
              <span className="alert-marker" aria-hidden="true">!</span>
              管理后台仅对管理员开放，当前账号是{isTeacher ? "教师" : "学生"}账号
            </p>
            <p>
              <Link className="link" href={gate.workspacePath}>
                {isTeacher ? "返回教师工作台" : "返回学生首页"}
              </Link>
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    /* Theme unification (owner 2026-12-01): the admin workspace joins
     * the student cartoon palette — `.app-shell--admin` re-declares the
     * rail tokens to the royal-blue family (--cq-pop-*) and shifts the
     * brand accents, while `.app-body--wash` + ShellBackdrop carry the
     * same page-ground wash the student shell wears (the admin-scoped
     * CSS in globals.css keeps the backdrop QUIETER — admin stays a
     * serious workstation, design-system §8). */
    <div className="app-shell app-shell--admin">
      <WorkspaceSidebar
        brand={{ href: "/admin/users", label: "智汇华师" }}
        groups={SIDEBAR_GROUPS}
      />
      <div className="app-body app-body--wash">
        <ShellBackdrop />
        <header className="app-topbar">
          <div className="app-topbar-inner">
            <span className="app-brand">智汇华师</span>
            <nav className="app-nav" aria-label="管理后台导航">
              {NAV_ITEMS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={navItemActive(pathname, item.href) ? "page" : undefined}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <div className="app-topbar-actions">
              <span className="app-user" title={state.me.nickname}>
                <span className="app-user-name">{state.me.nickname}</span>
                <span className="staff-role-tag">管理员</span>
              </span>
              <SwitchAccountButton />
              <StaffLogoutButton />
              <StaffMenuSheet label="管理后台菜单" items={NAV_ITEMS} />
            </div>
          </div>
        </header>
        <main className="app-main">
          <NicknameNudge me={state.me} />
          {children}
        </main>
      </div>
    </div>
  );
}
