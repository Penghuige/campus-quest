"use client";
/**
 * Authenticated student shell (patterns §2/§8): client island wrapping the
 * whole (student) route group. The session hook (SWR-style /me cache)
 * gates the group — anonymous visitors get the login CTA instead of a
 * page of failing sections, a session outage gets a retryable error, and
 * only STUDENT sessions reach the pages (design §10); a TEACHER/ADMIN
 * session gets guidance to the staff workspace (see `workspace.ts`).
 *
 * Pages inside stay Server Components; this file is the ONLY client
 * boundary of the shell (patterns §2: isolate the interactive child).
 *
 * Chrome verdict (backlog UX: the refresh shell jump): while the
 * session resolves, the pre-resolve frames (loading, error) render the
 * workspace geometry OPTIMISTICALLY when the server HTML carried
 * session evidence (`shellChromeFor` + the layout's cookie probe), so
 * a reload never repaints a different shell for the ~0.6s resolve
 * window. The user-data slots (rail account, topbar actions) render
 * as placeholders; the notification bell does NOT mount until the
 * session answers (no speculative polling).
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { SectionError } from "@/components/ui/sectionStates";
import { useSection } from "@/components/ui/useSection";
import { BottomNav } from "@/components/shell/BottomNav";
import { BrandLockup } from "@/components/shell/BrandLockup";
import { PosterWaitFrame } from "@/components/shell/PosterWaitFrame";
import { ShellBackdrop } from "@/components/shell/ShellBackdrop";
import { SwitchAccountButton } from "@/components/shell/SwitchAccountButton";
import { WorkspaceFolderTabs } from "@/components/shell/WorkspaceFolderTabs";
import { PRIMARY_NAV } from "@/components/shell/primaryNav";
import { BellIcon, GiftIcon, HomeIcon, PlazaIcon, TrophyIcon, UserIcon } from "@/components/shell/navIcons";
import { nicknameInitial } from "@/components/shell/nicknameInitial";
import { useSession, type MeProfile } from "@/features/auth/session";
import { NicknameNudge } from "@/features/auth/NicknameNudge";
import { ApprovalPendingBanner } from "@/features/auth/ApprovalPendingBanner";
import { shellChromeFor, type ShellHint } from "@/features/auth/shellChrome";
import { StaffRouteRedirect } from "@/features/auth/StaffRouteRedirect";
import { studentWorkspaceGate } from "@/features/auth/workspace";
import { OPERATIONS_NAV } from "@/features/innovation/InnovationNavigation";
import { getInnovationCapabilities } from "@/features/innovation/operationsApi";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { getAuthEpoch } from "@/lib/accessToken";

/* The desktop navigation contract (owner direction 2026-11-23):
 * primary + secondary destinations in ONE horizontal folder-tab strip
 * below the topbar; the narrow band keeps its fixed 5-slot bottom nav.
 * 我的任务 stays anchored on the dashboard (its only list surface);
 * 社区 stays anchored on task detail — V1 has neither route. */
const BOTTOM_NAV = [
  { href: "/", label: "首页", icon: <HomeIcon /> },
  { href: "/tasks", label: "协作广场", icon: <PlazaIcon /> },
  { href: "/rankings", label: "排行榜", icon: <TrophyIcon /> },
  { href: "/rewards", label: "积分奖励", icon: <GiftIcon /> },
  { href: "/profile", label: "我的", icon: <UserIcon /> },
] as const;

/* Audit #4: one grapheme-safe initial helper — see components/shell/nicknameInitial.
 * Nicknames are validated per grapheme cluster; Array.from splits ZWJ emoji. */

/** Routes whose pages mount the poster theme (owner 2026-11-27). The
 *  pre-resolve frame needs them too: `.home-poster` only exists after the
 *  session answers, so without this flag every refresh flashed the old
 *  blue chrome for the resolve window. */
const POSTER_ROUTES = new Set(["/", "/tasks", "/rankings", "/rewards", "/notifications", "/profile"]);

function isPosterRoute(pathname: string): boolean {
  return (
    POSTER_ROUTES.has(pathname) ||
    pathname.startsWith("/tasks/") ||
    pathname.startsWith("/claims/") ||
    pathname.startsWith("/profile/") ||
    pathname.startsWith("/innovation")
  );
}

/** The optimistic workspace frame: the authenticated shell's geometry
 * (folder tabs, degraded topbar strip with its actions pill, bottom
 * nav) with the session-dependent slots as placeholders. Serves the
 * loading frame (skeleton content) and the session-outage frame
 * (retryable error card) — a resolve or a retry then settles into
 * the authenticated shell WITHOUT a layout jump.
 */
function OptimisticWorkspaceShell({
  state,
  main,
  poster = false,
}: {
  state: "loading" | "error";
  main: ReactNode;
  poster?: boolean;
}) {
  return (
    <div className="app-shell" data-shell={state}>
      <div
        className="app-body app-body--wash"
        data-poster-wait={poster ? "true" : undefined}
      >
        <ShellBackdrop />
        <header className="app-topbar">
          <div className="app-topbar-inner">
            <BrandLockup />
            <div className="app-topbar-actions" aria-hidden="true">
              {/* The bell's glyph at rest — the real NotificationBell
               * polls, so it mounts only once the session answers. */}
              <span className="topbar-bell">
                <span className="bell-glyph">
                  <BellIcon />
                </span>
              </span>
              <span className="avatar-chip skeleton" />
            </div>
          </div>
        </header>
        <WorkspaceFolderTabs items={PRIMARY_NAV} label="主导航" />
        <main className="app-main" aria-busy={state === "loading" ? "true" : undefined}>
          {main}
        </main>
      </div>
      <BottomNav items={BOTTOM_NAV} />
    </div>
  );
}

/** The minimal single-column shell: the chrome for visitors WITHOUT
 * session evidence (the pre-resolve frames) and for everyone the
 * workspace is not for (anonymous card, staff guidance). */
function MinimalShell({ state, children }: { state: string; children?: ReactNode }) {
  return (
    <div className="app-shell" data-shell={state}>
      <div className="app-topbar">
        <div className="app-topbar-inner">
          <BrandLockup />
        </div>
      </div>
      <main className="app-main" aria-busy={state === "loading" ? "true" : undefined}>
        {children}
      </main>
    </div>
  );
}

export function StudentShell({
  children,
  sessionCookiePresent,
  shellHint,
}: {
  children: ReactNode;
  /** The layout's server-side probe: did the document request carry
   * the readable csrf cookie (session evidence)? */
  sessionCookiePresent: boolean;
  /** The mint's coarse role hint (cq_shell), when present — routes a
   * STAFF session's pre-resolve frames to the minimal chrome (their
   * terminal geometry here) instead of the student workspace. */
  shellHint: ShellHint | undefined;
}) {
  const { state, refresh } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const posterWait = isPosterRoute(pathname);

  // Start page (owner 2026-11-24): an anonymous visitor who lands on the
  // dashboard goes to /welcome. The no-evidence FIRST visit is already
  // redirected server-side by the layout; this effect covers the stale
  // path (a leftover csrf cookie whose /me answers 401). Other student
  // routes keep their existing sign-in card.
  useEffect(() => {
    if (state.status === "anonymous" && pathname === "/") {
      router.replace("/welcome");
    }
  }, [state.status, pathname, router]);

  if (state.status === "loading") {
    if (shellChromeFor("loading", sessionCookiePresent, shellHint) === "workspace") {
      return (
        <OptimisticWorkspaceShell
          state="loading"
          poster={posterWait}
          main={
            posterWait ? (
              <PosterWaitFrame />
            ) : (
              <>
                <span className="skeleton skeleton-line" style={{ width: "40%" }} />
                <span className="skeleton skeleton-line" />
                <span className="skeleton skeleton-block" />
              </>
            )
          }
        />
      );
    }
    if (shellHint === "staff") {
      // The staff redirect placeholder: the hint routes the pre-resolve
      // frame to minimal geometry carrying the SAME quiet copy the
      // redirect island shows — one placeholder across the whole jump.
      return (
        <MinimalShell state="loading">
          <p className="field-hint" role="status">
            正在前往工作台…
            <span className="spinner" aria-hidden="true" />
          </p>
        </MinimalShell>
      );
    }
    return (
      <MinimalShell state="loading">
        <span className="skeleton skeleton-line" style={{ width: "40%" }} />
        <span className="skeleton skeleton-line" />
        <span className="skeleton skeleton-block" />
      </MinimalShell>
    );
  }

  if (state.status === "anonymous") {
    // The dashboard hands an anonymous visitor to the start page (see
    // the effect above) — show the neutral skeleton for that one frame
    // instead of flashing the sign-in card.
    if (pathname === "/") {
      return (
        <MinimalShell state="loading">
          <span className="skeleton skeleton-line" style={{ width: "40%" }} />
          <span className="skeleton skeleton-line" />
          <span className="skeleton skeleton-block" />
        </MinimalShell>
      );
    }
    return (
      <div className="app-shell" data-shell="anonymous">
        <main className="auth-shell">
          <div className="auth-card">
            <div className="auth-head">
              <h1 className="auth-title">登录智汇华师</h1>
              <p className="auth-subtitle">
                领取项目单元、累积积分并兑换奖励
              </p>
            </div>
            <Link className="btn btn-primary btn-block" href="/login">
              去登录
            </Link>
            <p className="auth-alt-action">
              还没有账号？
              <Link className="link" href="/register">
                注册学生账号
              </Link>
            </p>
          </div>
        </main>
      </div>
    );
  }

  if (state.status === "error") {
    const errorCard = <SectionError error={state.error} onRetry={refresh} retryLabel="重新加载" />;
    if (shellChromeFor("error", sessionCookiePresent, shellHint) === "workspace") {
      return <OptimisticWorkspaceShell state="error" poster={posterWait} main={errorCard} />;
    }
    if (shellHint === "staff") {
      // A /me failure under a staff hint: the error frame lives INSIDE
      // the placeholder shell — a retry AND a way out (the session may
      // be dead), never an infinite 正在前往.
      return (
        <MinimalShell state="error">
          {errorCard}
          <p className="auth-alt-action">
            <Link className="link" href="/login">
              前往员工登录
            </Link>
          </p>
        </MinimalShell>
      );
    }
    return <MinimalShell state="error">{errorCard}</MinimalShell>;
  }

  // Role gate (PR #4 hardening Task 3): the student workspace mounts
  // ONLY for a STUDENT session. A TEACHER/ADMIN session is REDIRECTED
  // to its own workspace (audit item A, owner feedback 2026-10-15 —
  // the guidance card is retired for this family; true cross-role
  // errors keep their cards in the staff shells) — and because the
  // pages (children) never mount, none of the student-only sections
  // can fire their API calls from a staff session.
  const gate = studentWorkspaceGate(state.me.role);
  if (gate.kind !== "student") {
    return (
      <MinimalShell state="gate">
        <StaffRouteRedirect role={state.me.role} />
      </MinimalShell>
    );
  }

  return (
    <AuthenticatedWorkspaceShell
      key={`${state.me.id}:${getAuthEpoch()}`}
      me={state.me}
    >
      {children}
    </AuthenticatedWorkspaceShell>
  );
}

/**
 * The authenticated student workspace. It mounts only once the session
 * has answered, so the capabilities query below loads under the settled
 * account (and the key remount above re-reads it after every account
 * change). The operations entry stays hidden until the backend says the
 * account holds an operations grant — availability is server-authoritative
 * (design §10), so a grant-less student never sees a dead lead.
 */
function AuthenticatedWorkspaceShell({
  me,
  children,
}: {
  me: MeProfile;
  children: ReactNode;
}) {
  const { state: capabilities, retry } = useSection(() =>
    me.status === "ACTIVE"
      ? getInnovationCapabilities().then((data) => data.operations_enabled)
      : Promise.resolve(false),
  );
  const operationsEnabled = capabilities.status === "ready" && capabilities.data;
  const tabItems = operationsEnabled
    ? [...PRIMARY_NAV, OPERATIONS_NAV]
    : PRIMARY_NAV;
  return (
    <div className="app-shell" data-shell="workspace">
      <div className="app-body app-body--wash">
        <ShellBackdrop />
        <header className="app-topbar">
          <div className="app-topbar-inner">
            <BrandLockup />
            <div className="app-topbar-actions">
              <SwitchAccountButton />
              <NotificationBell />
              <Link
                className="avatar-chip"
                href="/profile"
                aria-label="我的账户"
                title="我的账户"
              >
                <span aria-hidden="true">{nicknameInitial(me.nickname)}</span>
              </Link>
            </div>
          </div>
        </header>
        <WorkspaceFolderTabs items={tabItems} label="主导航" />
        <main className="app-main">
          {capabilities.status === "error" ? (
            <SectionError
              error={capabilities.error}
              onRetry={retry}
              retryLabel="重新读取运营入口"
            />
          ) : null}
          <ApprovalPendingBanner me={me} />
          <NicknameNudge me={me} />
          {children}
        </main>
      </div>
      <BottomNav items={BOTTOM_NAV} />
    </div>
  );
}
