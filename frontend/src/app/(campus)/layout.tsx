import type { ReactNode } from "react";

import { InnovationShell } from "@/features/innovation/InnovationShell";

/**
 * Server frame for the campus (innovation) route group (patterns §2):
 * the shell is one client island (session gate + the innovation
 * navigation); every page inside stays a Server Component that mounts
 * its own data islands.
 */
export default function CampusLayout({ children }: { children: ReactNode }) {
  // The 创新创业 group rides the homepage poster theme (owner 2026-11-27):
  // same paper ground, mint band and glass cards; the photo collage stays
  // a homepage-only element.
  return (
    <InnovationShell>
      <div className="home-poster poster-plain">{children}</div>
    </InnovationShell>
  );
}
