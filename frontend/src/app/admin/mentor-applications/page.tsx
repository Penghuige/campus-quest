import type { Metadata } from "next";

import { MentorApplicationAdmin } from "@/features/mentors/MentorApplicationAdmin";

export const metadata: Metadata = { title: "导师认定 · 智汇华师 管理后台" };

export default function MentorApplicationsPage() {
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">导师认定</h1>
        <p className="page-subtitle">查看教师提交的导师档案快照，通过后展示在导师库。</p>
      </div>
      <MentorApplicationAdmin />
    </>
  );
}
