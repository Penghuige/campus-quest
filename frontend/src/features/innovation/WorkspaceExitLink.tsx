"use client";
/**
 * The single exit back to the visitor's own workspace. Owner 2026-11-28:
 * every innovation page renders it as the last element of its mint
 * headline band (the topbar keeps only the brand).
 */
import Link from "next/link";

import { useSession } from "@/lib/session";
import { landingPathForRole } from "@/lib/workspace";

export function WorkspaceExitLink({ className }: { className?: string }) {
  const { state } = useSession();
  if (state.status !== "authenticated") return null;
  return (
    <Link
      className={className ?? "back-link workspace-exit-link"}
      href={landingPathForRole(state.me.role)}
    >
      返回工作台
    </Link>
  );
}
