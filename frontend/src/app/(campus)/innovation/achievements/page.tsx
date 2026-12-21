import type { Metadata } from "next";

import { PublicAchievementsView } from "@/features/innovation/PublicAchievementsView";

export const metadata: Metadata = {
  title: "校内成果 · 智汇华师",
  description: "了解项目进展与已核实作品",
};

export default function AchievementsPage() {
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">校内成果</h1>
        <p className="page-subtitle">了解项目进展与已核实作品</p>
      </div>
      <PublicAchievementsView />
    </>
  );
}
