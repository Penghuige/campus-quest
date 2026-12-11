import type { Metadata } from "next";
import Link from "next/link";

import { MentorDetailView } from "@/features/mentors/MentorDetailView";

export const metadata: Metadata = { title: "导师详情 · 智汇华师" };

export default async function TeacherMentorDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <>
      <div className="page-head mentor-detail-head">
        <div className="mentor-head__copy">
          <h1 className="page-title">导师库</h1>
          <p className="page-subtitle">按研究方向与指导方式查找校内导师</p>
          <p className="field-hint">导师资料由教师本人提交并经管理员认定后公开展示。</p>
        </div>
        <Link className="back-link" href="/teacher/mentors">← 返回导师库</Link>
      </div>
      <MentorDetailView id={id} />
    </>
  );
}
