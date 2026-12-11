import type { Metadata } from "next";
import Link from "next/link";

import { ProjectDraftsView } from "@/features/innovation/ProjectDraftsView";

export const metadata: Metadata = {
  title: "我的项目 · 智汇华师",
  description: "准备仅自己可见的创新创业项目概况",
};

export default function ProjectDraftsPage() {
  return (
    <div className="home-poster poster-plain">
      <div className="page-head">
        <Link className="back-link" href="/profile">返回我的档案</Link>
        <h1 className="page-title">我的项目</h1>
        <p className="page-subtitle">仅自己可见。先记录项目概况，未完成的内容可以稍后补充。</p>
        <Link className="section-link" href="/profile/owner-profile">准备负责人资料</Link>
      </div>
      <ProjectDraftsView />
    </div>
  );
}
