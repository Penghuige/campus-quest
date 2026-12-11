"use client";
/**
 * The staff shells' loading frame (owner feedback 2026-10-15, third
 * item): PATH IS GEOMETRY — an /admin/* or /teacher/* document renders
 * its workspace's own chrome shape from the very first frame (the
 * route group itself is the geometry hint; no cookie needed), so a
 * refresh never paints the white-bar topbar the old loading branch
 * showed. The student shell's optimistic-workspace philosophy (I15)
 * generalized to the staff groups: sidebar rail + topbar nav are
 * static config and render for real; only the USER-data slots (the
 * account cluster) are placeholder skeletons, mirroring the student
 * OptimisticWorkspaceShell's aria-hidden action cluster.
 *
 * Non-admin/teacher sessions see this frame too during resolve — the
 * gate then renders its guidance card INSIDE the same shell family
 * (minimal), an accepted within-family correction, never a cross-shape
 * flash of a DIFFERENT workspace style.
 */
import Link from "next/link";
import type { ReactNode } from "react";

import { WorkspaceFolderTabs } from "./WorkspaceFolderTabs";
import { WorkspaceSidebar, navItemActive, type SideNavItem } from "./WorkspaceSidebar";
import { usePathname } from "next/navigation";

export function StaffShellSkeleton({
  brandHref,
  navLabel,
  navItems,
  sidebarGroupLabel,
  navVariant = "sidebar",
  theme,
  children,
}: {
  brandHref: string;
  navLabel: string;
  navItems: readonly SideNavItem[];
  sidebarGroupLabel: string;
  /** The teacher workspace rides folder tabs; the admin workspace keeps
   * the ink rail (owner direction 2026-11-23). */
  navVariant?: "sidebar" | "tabs";
  /** Shell theme (owner 2026-12-01): "admin" mounts the unified royal-
   * blue rail + wash ground (`.app-shell--admin`) so the pre-resolve
   * frame matches the settled admin shell — PATH IS GEOMETRY extends to
   * THEME: a refresh never flashes the old ink palette. */
  theme?: "admin";
  /** The page content's own loading placeholder. */
  children?: ReactNode;
}) {
  const pathname = usePathname();
  const groups = [{ label: sidebarGroupLabel, items: navItems }] as const;
  const shellClass = theme === "admin" ? "app-shell app-shell--admin" : "app-shell";
  const bodyClass = theme === "admin" ? "app-body app-body--wash" : "app-body";

  if (navVariant === "tabs") {
    return (
      <div className={shellClass} data-shell="loading">
        <div className={bodyClass}>
          <header className="app-topbar">
            <div className="app-topbar-inner">
              <span className="app-brand">智汇华师</span>
              <div className="app-topbar-actions" aria-hidden="true">
                <span className="avatar-chip skeleton" />
              </div>
            </div>
          </header>
          <WorkspaceFolderTabs items={navItems} label={navLabel} />
          <main className="app-main" aria-busy="true">
            {children ?? (
              <>
                <span className="skeleton skeleton-line" style={{ width: "40%" }} />
                <span className="skeleton skeleton-line" />
                <span className="skeleton skeleton-block" />
              </>
            )}
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className={shellClass} data-shell="loading">
      <WorkspaceSidebar brand={{ href: brandHref, label: "智汇华师" }} groups={groups} />
      <div className={bodyClass}>
        <header className="app-topbar">
          <div className="app-topbar-inner">
            <span className="app-brand">智汇华师</span>
            <nav className="app-nav" aria-label={navLabel}>
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={navItemActive(pathname, item.href) ? "page" : undefined}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <div className="app-topbar-actions" aria-hidden="true">
              <span className="avatar-chip skeleton" />
            </div>
          </div>
        </header>
        <main className="app-main" aria-busy="true">
          {children ?? (
            <>
              <span className="skeleton skeleton-line" style={{ width: "40%" }} />
              <span className="skeleton skeleton-line" />
              <span className="skeleton skeleton-block" />
            </>
          )}
        </main>
      </div>
    </div>
  );
}
