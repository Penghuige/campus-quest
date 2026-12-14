import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { TeacherShell } from "./_components/TeacherShell";
import { CSRF_COOKIE_NAME } from "@/lib/csrf";

/**
 * Server frame for the teacher workspace (patterns §2): the staff shell
 * is one client island (session gate + staff navigation); every page
 * inside stays a Server Component that renders its own client data
 * islands. The guard reuses the shared session (no second /me surface).
 *
 * Owner 2026-11-28: the teacher workspace adopts the student poster
 * board theme. Wrapping the authenticated children in `home-poster
 * poster-plain` (the same marker the (campus) layout uses for
 * innovation) lets the `:has(.home-poster)` rules restyle the shared
 * topbar/folder-tabs/backdrop to the poster palette — the teacher pages
 * already render the same `.page-head` primitives, so the mint banner
 * and paper board come along for free. Only the authenticated frame
 * passes `children`, so the loading/anonymous/gate frames keep their
 * own transient chrome.
 *
 * Refresh-flash fix (mirrors the student shell, owner 2026-11-28): the
 * readable csrf_token cookie is the only session artifact a document
 * request carries. Its PRESENCE tells the shell it may render the
 * optimistic poster workspace geometry in the very first server HTML,
 * so a reload never flashes the old blue/white skeleton for the
 * session-resolve window. Reading it opts the /teacher subtree into
 * dynamic rendering — these pages were never cacheable payloads anyway.
 */
export default async function TeacherLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const sessionCookiePresent = cookieStore.has(CSRF_COOKIE_NAME);
  return (
    <TeacherShell sessionCookiePresent={sessionCookiePresent}>
      <div className="home-poster poster-plain">{children}</div>
    </TeacherShell>
  );
}
