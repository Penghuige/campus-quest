import type { Metadata } from "next";
import Link from "next/link";

import { PublicTalentsView } from "@/features/innovation/PublicTalentsView";
import { talentListHref } from "@/features/innovation/talentQuery";

export const metadata: Metadata = { title: "人才档案 · 智汇华师" };

export default async function TeacherTalentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, values] = await Promise.all([params, searchParams]);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (Array.isArray(value)) for (const item of value) query.append(key, item);
    else if (value !== undefined) query.set(key, value);
  }
  const queryString = query.toString();
  return (
    <>
      <div className="page-head mentor-detail-head">
        <div className="mentor-head__copy">
          <h1 className="page-title">人才库</h1>
          <p className="page-subtitle">按能力与合作意向寻找同学</p>
          <p className="field-hint">仅展示同学本人确认公开的档案。</p>
        </div>
        <Link className="back-link" href={talentListHref(queryString).replace('/innovation/talents', '/teacher/talents')}>← 返回人才库</Link>
      </div>
      <PublicTalentsView id={id} basePath="/teacher/talents" query={queryString} />
    </>
  );
}
