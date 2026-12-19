/**
 * The student primary navigation contract (owner direction 2026-11-23):
 * one horizontal folder-tab strip below the topbar. Shared by the
 * student shell and the innovation shell so entering 创新创业 keeps the
 * first-level strip in place (owner 2026-11-28).
 */
import {
  FolderIcon,
  GiftIcon,
  HomeIcon,
  InboxIcon,
  PlazaIcon,
  RibbonIcon,
  TasksIcon,
  SlotsIcon,
  TrophyIcon,
  UserIcon,
} from "./navIcons";
import type { SideNavItem } from "./WorkspaceSidebar";

export const PRIMARY_NAV = [
  { href: "/", label: "首页", icon: <HomeIcon /> },
  { href: "/claims", label: "我的任务", icon: <TasksIcon /> },
  { href: "/innovation/mentors", label: "导师库", icon: <UserIcon /> },
  {
    href: "/innovation/projects",
    label: "项目库",
    icon: <FolderIcon />,
  },
  {
    href: "/innovation/talents",
    label: "人才库",
    icon: <SlotsIcon width="20" height="20" strokeWidth="1.8" />,
  },
  {
    href: "/innovation/recruitments",
    label: "正在招募",
    icon: <InboxIcon />,
  },
  {
    href: "/innovation/achievements",
    label: "校内成果",
    icon: <RibbonIcon />,
  },
  { href: "/tasks", label: "协作广场", icon: <PlazaIcon /> },
  { href: "/rankings", label: "排行榜", icon: <TrophyIcon /> },
  { href: "/rewards", label: "积分奖励", icon: <GiftIcon /> },
] as const satisfies readonly SideNavItem[];
