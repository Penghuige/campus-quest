"use client";
/**
 * Horizontal folder-tab navigation for the student and teacher desktop
 * shells (owner direction 2026-11-23): the rail's vertical list becomes
 * a browser-style tab strip below the topbar — ink base, white labels,
 * a raised active tab carrying the brand keyline. Mobile keeps its
 * bottom nav / menu sheet, so no destination is lost.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

import { navItemActive, type SideNavItem } from "./WorkspaceSidebar";

export function WorkspaceFolderTabs({
  items,
  label,
  activeHref,
}: {
  items: readonly SideNavItem[];
  label: string;
  /** Override the active-route detection (dev previews / unit tests).
   *  Defaults to the current pathname so every real shell keeps
   *  route-driven `aria-current` — only pass this when the rendered
   *  route is not one of the items (e.g. a chrome preview page). */
  activeHref?: string;
}) {
  const pathname = usePathname();
  const activePath = activeHref ?? pathname;
  return (
    <nav className="app-tabbar" aria-label={label}>
      <div className="app-tabbar-inner">
        {items.map((item) =>
          item.disabled ? (
            <span
              key={item.href}
              className="folder-tab folder-tab-disabled"
              aria-disabled="true"
            >
              {item.icon ? (
                <span className="folder-tab-icon" aria-hidden="true">
                  {item.icon}
                </span>
              ) : null}
              <span>{item.label}</span>
            </span>
          ) : (
            <Link
              key={item.href}
              className="folder-tab"
              href={item.href}
              aria-current={navItemActive(activePath, item.href) ? "page" : undefined}
            >
              {item.icon ? (
                <span className="folder-tab-icon" aria-hidden="true">
                  {item.icon}
                </span>
              ) : null}
              <span>{item.label}</span>
            </Link>
          ),
        )}
      </div>
    </nav>
  );
}
