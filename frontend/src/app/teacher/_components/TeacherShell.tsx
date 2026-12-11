"use client";
/**
 * Staff shell for the /teacher workspace (design §8 Teacher; patterns §2).
 *
 * The session gate REUSES the student shell's `useSession` (SWR-style /me
 * cache) with a STAFF rule: TEACHER/ADMIN pass, a STUDENT session gets
 * the permission-denied panel (design §10: explain + navigate back, not a
 * page of failing sections), anonymous visitors get the staff-login CTA.
 * ACTIVE-account and confirmed-TOTP enforcement stays with the backend's
 * `require_staff_management_actor` — a 403 surfaces through each
 * section's error state, never a client-side guess.
 *
 * The nav is deliberately distinct from the student shell: review queue
 * first (the workbench's primary loop), then task management. Per-task
 * surfaces (import, statistics, community moderation) hang off the task
 * detail, so no separate nav entries exist for them. The mentor entries
 * (owner 2026-12-06) bring the student-side directory into the teacher
 * workspace and add the teacher's own certification form.
 */
import Link from "next/link";
import type { ReactNode } from "react";

import { SectionError } from "@/components/ui/sectionStates";
import { BrandLockup } from "@/components/shell/BrandLockup";
import { StaffLogoutButton } from "@/components/shell/StaffLogoutButton";
import { SwitchAccountButton } from "@/components/shell/SwitchAccountButton";
import { StaffMenuSheet } from "@/components/shell/StaffMenuSheet";
import { WorkspaceFolderTabs } from "@/components/shell/WorkspaceFolderTabs";
import { StaffShellSkeleton } from "@/components/shell/StaffShellSkeleton";
import { ShellBackdrop } from "@/components/shell/ShellBackdrop";
import {
  FolderIcon,
  ProfileCardIcon,
  ReviewIcon,
  SlotsIcon,
  TasksIcon,
  UserIcon,
} from "@/components/shell/navIcons";
import { useSession } from "@/features/auth/session";
import { NicknameNudge } from "@/features/auth/NicknameNudge";
import { teacherWorkspaceGate } from "@/features/auth/workspace";
import { Button } from "@/components/ui/button";

/* Plan 11 Task 3 navigation, now a horizontal folder-tab strip (owner
 * direction 2026-11-23); per-task surfaces (import, statistics,
 * community moderation) hang off the task detail, so no separate nav
 * entries exist for them. */
const NAV_ITEMS = [
  { href: "/teacher/reviews", label: "审核队列", icon: <ReviewIcon /> },
  // Owner 2026-12-06: the student-side directories are now browsable in
  // the teacher workspace; icons stay identical to the student strip.
  { href: "/teacher/mentors", label: "导师库", icon: <UserIcon /> },
  { href: "/teacher/mentor-profile", label: "我的导师档案", icon: <ProfileCardIcon /> },
  { href: "/teacher/projects", label: "项目库", icon: <FolderIcon /> },
  {
    href: "/teacher/talents",
    label: "人才库",
    icon: <SlotsIcon width="20" height="20" strokeWidth="1.8" />,
  },
  { href: "/teacher/tasks", label: "实践管理", icon: <TasksIcon /> },
  // Defect #17 (QA 2026-10-03): the workspace's own profile page — a
  // first-class nav entry so the page is discoverable post-login.
  { href: "/teacher/profile", label: "个人信息", icon: <UserIcon /> },
] as const;

/**
 * Optimistic workspace frame for the loading window when the document
 * request carried session evidence (see teacher/layout.tsx). Renders the
 * authenticated shell's geometry — poster-wash body, topbar, folder
 * tabs — with the session-dependent slots as placeholders, so a reload
 * settles into the authenticated frame WITHOUT a blue/white skeleton
 * flash. Mirrors the student shell's OptimisticWorkspaceShell.
 */
function OptimisticTeacherFrame({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell" data-shell="loading">
      <div className="app-body app-body--wash" data-poster-wait="true">
        <ShellBackdrop />
        <header className="app-topbar">
          <div className="app-topbar-inner">
            <BrandLockup />
            <div className="app-topbar-actions" aria-hidden="true">
              <span className="app-user">
                <span className="app-user-name skeleton" style={{ width: "3rem", display: "inline-block" }} />
                <span className="staff-role-tag">教师</span>
              </span>
              <StaffMenuSheet label="教师工作台菜单" items={NAV_ITEMS} />
            </div>
          </div>
        </header>
        <WorkspaceFolderTabs items={NAV_ITEMS} label="教师工作台导航" />
        <main className="app-main" aria-busy="true">
          {children}
        </main>
      </div>
    </div>
  );
}

export function TeacherShell({
  children,
  sessionCookiePresent = false,
}: {
  children: ReactNode;
  sessionCookiePresent?: boolean;
}) {
  const { state, refresh } = useSession();

  if (state.status === "loading") {
    // PATH IS GEOMETRY (owner feedback 2026-10-15): the /teacher group
    // renders its own workspace shape from the first frame. When the
    // document request carried session evidence, render the poster
    // geometry immediately (no blue/white skeleton flash on refresh).
    if (sessionCookiePresent) {
      return <OptimisticTeacherFrame>{children}</OptimisticTeacherFrame>;
    }
    return (
      <StaffShellSkeleton
        brandHref="/teacher/reviews"
        navLabel="教师工作台导航"
        navItems={NAV_ITEMS}
        sidebarGroupLabel="教师工作台"
        navVariant="tabs"
      />
    );
  }

  if (state.status === "anonymous") {
    return (
      <div className="app-shell">
        <main className="auth-shell">
          <div className="auth-card">
            <div className="auth-head">
              <h1 className="auth-title">员工工作台</h1>
              <p className="auth-subtitle">实践管理与提交审核需要员工账号登录</p>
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
            <BrandLockup />
          </div>
        </div>
        <main className="app-main">
          <SectionError error={state.error} onRetry={refresh} retryLabel="重新加载" />
        </main>
      </div>
    );
  }

  // Role gate (`workspace.ts`, PR #4 hardening Task 3): the staff
  // workspace mounts ONLY for TEACHER/ADMIN; a STUDENT session gets the
  // permission guidance (design §10: explain + navigate back), never a
  // page of 403ing sections.
  const gate = teacherWorkspaceGate(state.me.role);
  if (gate.kind === "student-guidance") {
    return (
      <div className="app-shell">
        <div className="app-topbar">
          <div className="app-topbar-inner">
            <BrandLockup />
          </div>
        </div>
        <main className="app-main">
          <div className="alert alert-error" role="alert">
            <p>
              <span className="alert-marker" aria-hidden="true">!</span>
              教师工作台仅对教师与管理员开放，当前账号是学生账号
            </p>
            <p>
              <Link className="link" href={gate.workspacePath}>
                返回学生首页
              </Link>
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <div className="app-body app-body--wash">
        <ShellBackdrop />
        <header className="app-topbar">
          <div className="app-topbar-inner">
            <BrandLockup />
            <div className="app-topbar-actions">
              <span className="app-user" title={state.me.nickname}>
                <span className="app-user-name">{state.me.nickname}</span>
                <span className="staff-role-tag">
                  {state.me.role === "ADMIN" ? "管理员" : "教师"}
                </span>
              </span>
              <SwitchAccountButton />
              <StaffLogoutButton />
              <StaffMenuSheet label="教师工作台菜单" items={NAV_ITEMS} />
            </div>
          </div>
        </header>
        <WorkspaceFolderTabs items={NAV_ITEMS} label="教师工作台导航" />
        <main className="app-main">
          <NicknameNudge me={state.me} />
          {children}
        </main>
      </div>
    </div>
  );
}
