import Link from "next/link";

import { PublicRecruitmentsView } from "@/features/innovation/PublicRecruitmentsView";

export const metadata = { title: "招募岗位 · 智汇华师" };

export default async function RecruitmentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <>
      <div className="page-head mentor-detail-head">
        <div className="mentor-head__copy">
          <h1 className="page-title">正在招募</h1>
          <p className="page-subtitle">校内招募由有资格的项目负责人独立发布，免审。</p>
          <p className="field-hint">岗位详情包含项目介绍、主要职责与能力要求。</p>
        </div>
        <Link className="back-link" href="/innovation/recruitments">← 返回招募列表</Link>
      </div>
      <PublicRecruitmentsView id={(await params).id} />
    </>
  );
}
