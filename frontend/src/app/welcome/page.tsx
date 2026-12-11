import type { Metadata } from "next";

import { WelcomeStage } from "@/features/welcome/WelcomeStage";

export const metadata: Metadata = {
  title: "智汇华师 · 创新创业平台",
  description: "华南师范大学双创中心 · 智汇华师创新创业平台",
};

/**
 * The start page (owner 2026-11-24): the approved landing reference,
 * ported scene by scene — campus-ink hero, photo/copy intro, the
 * 聚树成印 scroll journey — ending on the seal button that hands over
 * to /login. It mounts no workspace shell.
 */
export default function WelcomePage() {
  return <WelcomeStage />;
}
