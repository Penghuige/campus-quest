"use client";
/**
 * The single exit back to the visitor's own workspace. Owner 2026-11-28:
 * every innovation page renders it as the last element of its mint
 * headline band (the topbar keeps only the brand).
 */
import Link from "next/link";

import { useSession } from "@/features/auth/session";
import { landingPathForRole } from "@/features/auth/workspace";

export function WorkspaceExitLink() {
  const { state } = useSession();
  if (state.status !== "authenticated") return null;
  return (
    <Link
      className="back-link workspace-exit-link"
      href={landingPathForRole(state.me.role)}
    >
      返回工作台
    </Link>
  );
}
