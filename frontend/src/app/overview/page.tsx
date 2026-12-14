import type { Metadata } from "next";

import { OverviewStage } from "@/features/overview/OverviewStage";

export const metadata: Metadata = {
  title: "校园总览 · 智汇华师",
  description: "智汇华师校园总览：项目、积分、导师库、人才库、项目库与校内成果",
};

/**
 * The public poster overview between the landing and the login page
 * (owner 2026-12-06). Every entry on it points at /login; it reads no
 * backend data. The landing hands over here, and a click opens the
 * unified login form.
 */
export default function OverviewPage() {
  return <OverviewStage />;
}
