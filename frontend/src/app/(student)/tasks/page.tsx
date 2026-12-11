import type { Metadata } from "next";

import { TaskDiscovery } from "@/features/tasks/TaskDiscovery";

export const metadata: Metadata = {
  title: "协作广场 · 智汇华师",
  description: "浏览可领取的项目，查看奖励、截止时间与评分",
};

/** Task discovery (spec §42 Task Card): server shell + discovery island. */
export default function TasksPage() {
  return (
    <div className="home-poster poster-plain">
      <div className="page-head">
        <h1 className="page-title">协作广场</h1>
        <p className="page-subtitle">领取项目单元前，可以先看项目卡信息</p>
      </div>
      <TaskDiscovery />
    </div>
  );
}
