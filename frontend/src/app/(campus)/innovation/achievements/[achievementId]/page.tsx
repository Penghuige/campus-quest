import type { Metadata } from "next";
import Link from "next/link";

import { PublicAchievementsView } from "@/features/innovation/PublicAchievementsView";

export const metadata: Metadata = {
  title: "成果详情 · 智汇华师",
};

export default async function AchievementPage({ params }: { params: Promise<{ achievementId: string }> }) {
  const { achievementId } = await params;
  return (
    <>
      <Link className="back-link" href="/innovation/achievements">返回校内成果</Link>
      <PublicAchievementsView id={achievementId} />
    </>
  );
}
