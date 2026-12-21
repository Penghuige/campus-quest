import type { Metadata } from "next";

import { AchievementReviewsView } from "@/features/innovation/AchievementReviewsView";

export const metadata: Metadata = {
  title: "双创运营工作台 · 智汇华师",
};

export default function ReviewsPage() {
  return (
    <div className="home-poster poster-plain">
      <div className="page-head">
        <h1 className="page-title">双创运营工作台</h1>
        <p className="page-subtitle">领取待办，核对提交版本，明确反馈结果</p>
      </div>
      <AchievementReviewsView />
    </div>
  );
}
