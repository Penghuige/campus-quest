import Link from "next/link";

import { PublicProjectsView } from "@/features/innovation/PublicProjectsView";
import { recruitmentQuery } from "@/features/innovation/recruitmentQuery";

export const metadata = { title: "校内项目 · 智汇华师" };

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  return (
    <>
      <div className="page-head mentor-detail-head">
        <div className="mentor-head__copy">
          <h1 className="page-title">项目库</h1>
          <p className="page-subtitle">浏览已核实成果及负责人独立发布的招募项目</p>
          <p className="field-hint">项目详情展示概述、已核实成果与正在招募的岗位。</p>
        </div>
        <Link className="back-link" href="/innovation/projects">← 返回项目库</Link>
      </div>
      <PublicProjectsView id={id} query={recruitmentQuery(query, true)} />
    </>
  );
}
