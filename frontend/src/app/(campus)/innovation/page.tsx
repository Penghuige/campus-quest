import type { Metadata } from "next";
import Link from "next/link";

import { FolderIcon, ReviewIcon, SlotsIcon, TrophyIcon } from "@/components/shell/navIcons";
import { PublicRecruitmentsView } from "@/features/innovation/PublicRecruitmentsView";
import { WorkspaceExitLink } from "@/features/innovation/WorkspaceExitLink";

export const metadata: Metadata = { title: "创新创业 · 智汇华师" };

/* Owner 2026-11-28: the four sections are a vertical sidebar in the
 * white band below the mint headline (not a card); the hints sit in
 * the main column to its right. */
const SECTIONS = [
  {
    href: "/innovation/talents",
    label: "人才库 · 找同学",
    desc: "按能力与合作意向寻找同学",
    icon: <SlotsIcon width="20" height="20" strokeWidth="1.8" />,
  },
  {
    href: "/innovation/projects",
    label: "项目库",
    desc: "浏览已核实成果及负责人独立发布的招募项目",
    icon: <FolderIcon />,
  },
  {
    href: "/innovation/achievements",
    label: "校内成果",
    desc: "了解项目进展与已核实作品",
    icon: <TrophyIcon />,
  },
  {
    href: "/innovation/recruitments",
    label: "正在招募",
    desc: "校内招募由有资格的项目负责人独立发布，免审",
    icon: <ReviewIcon />,
  },
] as const;

export default function InnovationPage() {
  return <>
    <div className="page-head">
      <h1 className="page-title">创新创业</h1>
      <p className="page-subtitle">浏览校内成果、项目、招募与人才，了解项目与实践方向</p>
      <p className="field-hint">演示阶段：使用预置账号；演示资料为模拟内容。学校统一身份认证尚未接入。</p>
      <WorkspaceExitLink />
    </div>
    <div className="innovation-layout">
      <nav className="innovation-sidebar" aria-label="双创板块">
        {SECTIONS.map((section) => (
          <Link className="innovation-sidebar-link" href={section.href} key={section.href}>
            <span className="innovation-sidebar-icon" aria-hidden="true">
              {section.icon}
            </span>
            <span className="innovation-sidebar-text">
              <span className="innovation-sidebar-label">{section.label}</span>
              <span className="innovation-sidebar-desc">{section.desc}</span>
            </span>
          </Link>
        ))}
      </nav>
      <div className="innovation-main">
        <PublicRecruitmentsView query="limit=4" compact />
        <p className="field-hint">项目库汇总已核实成果与负责人独立发布的招募项目；招募免审，内容未经成果核实。</p>
        <p className="field-hint">校内成果须审核通过后才公开；人才档案由同学本人主动确认公开，资料为自述。</p>
        <p className="field-hint">学生可在「我的档案」的「我的项目」中管理项目草稿、成果草稿与招募岗位。导师库由教师本人提交档案并经管理员认定后展示。</p>
      </div>
    </div>
  </>;
}
