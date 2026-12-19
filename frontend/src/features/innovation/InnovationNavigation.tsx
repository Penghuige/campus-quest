import {
  FolderIcon,
  ReviewIcon,
  SlotsIcon,
  TrophyIcon,
  UserIcon,
} from "@/components/shell/navIcons";
import type { SideNavItem } from "@/components/shell/WorkspaceSidebar";

/**
 * Public browsing and the independently authorized operations workspace.
 *
 * Batch 2 keeps the working tree's SideNavItem contract (no PR-only
 * `exclude` field); the current Student/Teacher/Admin shells still
 * build their innovation entries locally, so this module is the shared
 * contract for the batch-4 shell integration, not a mounted nav today.
 */
export const INNOVATION_NAV: SideNavItem = {
  href: "/innovation",
  label: "创新创业",
  icon: <ReviewIcon />,
};

export const OPERATIONS_NAV: SideNavItem = {
  href: "/innovation/reviews",
  label: "双创运营工作台",
  icon: <ReviewIcon />,
};

/**
 * The five innovation section destinations in one place so the hub
 * directory, the shared top strip and the narrow bottom bar can never
 * drift (the hub previously omitted 导师库 and duplicated a subset of
 * the primary strip). `label` is the compact bottom-nav name;
 * `hubLabel` is the hub doorway label pinned by the navigation contract.
 */
export const INNOVATION_SECTIONS = [
  {
    href: "/innovation/talents",
    label: "人才库",
    hubLabel: "人才库 · 找同学",
    desc: "按能力与合作意向寻找同学",
    icon: <SlotsIcon width="20" height="20" strokeWidth="1.8" />,
  },
  {
    href: "/innovation/mentors",
    label: "导师库",
    hubLabel: "导师库",
    desc: "按研究方向与指导方式寻找校内导师",
    icon: <UserIcon width="20" height="20" strokeWidth="1.8" />,
  },
  {
    href: "/innovation/projects",
    label: "项目库",
    hubLabel: "项目库",
    desc: "浏览已核实成果及负责人独立发布的招募项目",
    icon: <FolderIcon />,
  },
  {
    href: "/innovation/achievements",
    label: "校内成果",
    hubLabel: "校内成果",
    desc: "了解项目进展与已核实作品",
    icon: <TrophyIcon />,
  },
  {
    href: "/innovation/recruitments",
    label: "正在招募",
    hubLabel: "正在招募",
    desc: "校内招募由有资格的项目负责人独立发布，免审",
    icon: <ReviewIcon />,
  },
] as const;
