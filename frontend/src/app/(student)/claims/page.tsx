import type { Metadata } from "next";
import Link from "next/link";

import { ClaimsHistoryView } from "@/features/submissions/ClaimsHistoryView";

export const metadata: Metadata = {
  title: "我的任务 · 智汇华师",
  description: "查看进行中的任务、待修改任务与历史完成记录",
};

export default function ClaimsPage() {
  return (
    <div className="home-poster poster-plain">
      <div className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title">我的任务</h1>
          <p className="page-subtitle">进行中的任务、待修改提醒和历史完成记录都在这里</p>
        </div>
        <Link className="link back-link" href="/tasks">
          浏览更多项目
        </Link>
      </div>
      <ClaimsHistoryView />
    </div>
  );
}