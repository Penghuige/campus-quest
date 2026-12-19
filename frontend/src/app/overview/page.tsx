import type { Metadata } from "next";

import { OverviewStage } from "@/features/overview/OverviewStage";

export const metadata: Metadata = {
  title: "功能预览 · 智汇华师",
  description: "智汇华师功能预览：项目、积分、导师库、人才库、项目库与校内成果界面示意（演示数据）",
};

/**
 * The public poster overview between the landing and the login page
 * (owner 2026-12-06). It is a static preview with demo data; every entry
 * points at /login (or /register for account creation) and it reads no
 * backend data. The landing hands over here, and a click opens the
 * unified login form.
 */
export default function OverviewPage() {
  return <OverviewStage />;
}
