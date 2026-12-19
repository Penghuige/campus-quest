import type { Metadata } from "next";
import Link from "next/link";

import { INNOVATION_SECTIONS } from "@/features/innovation/InnovationNavigation";
import { PublicRecruitmentsView } from "@/features/innovation/PublicRecruitmentsView";

export const metadata: Metadata = {
  title: "创新创业 · 智汇华师",
  description: "浏览校内成果、项目、招募与人才，了解项目与实践方向",
};

export default function InnovationPage() {
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">创新创业</h1>
        <p className="page-subtitle">浏览校内成果、项目、招募与人才，了解项目与实践方向</p>
      </div>
      <div className="innovation-layout">
        <nav className="innovation-sidebar" aria-label="双创板块">
          {INNOVATION_SECTIONS.map((section) => (
            <Link className="innovation-sidebar-link" href={section.href} key={section.href}>
              <span className="innovation-sidebar-icon" aria-hidden="true">
                {section.icon}
              </span>
              <span className="innovation-sidebar-text">
                <span className="innovation-sidebar-label">{section.hubLabel}</span>
                <span className="innovation-sidebar-desc">{section.desc}</span>
              </span>
            </Link>
          ))}
        </nav>
        <div className="innovation-main">
          <PublicRecruitmentsView query="limit=4" compact />
          <p className="field-hint">
            招募免审、内容未经成果核实；校内成果须审核通过后公开；人才档案由本人确认公开；导师资料经管理员认定后展示。项目草稿、成果草稿与招募岗位可在「我的档案」→「我的项目」中管理。
          </p>
        </div>
      </div>
    </>
  );
}
