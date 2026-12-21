import type { Metadata } from "next";
import Link from "next/link";

import { DashboardView } from "@/features/dashboard/DashboardView";
import { assetPath } from "@/lib/assetPath";

export const metadata: Metadata = {
  title: "我的主页 · 智汇华师",
  description: "需要处理的项目、积分与奖励进度、月度排名",
};

/**
 * Student dashboard (spec §42). The shell (layout) already gates on the
 * session; this page composes the dashboard island, whose sections each
 * own their loading/empty/error states.
 *
 * Owner 2026-11-26: the 海报拼接版 mockup is the layout authority here —
 * breadcrumb + mixed editorial headline + quick links + taped collage
 * photo + torn edge, then the poster task board. All decorations are
 * aria-hidden; the quick links keep their mockup labels but point at real
 * destinations (/tasks, the hero card, the claim board).
 */
export default function StudentHomePage() {
  return (
    <div className="home-poster">
      <div className="page-head">
        <div className="page-head-copy">
          <p className="page-breadcrumb">
            <span className="crumb-current">首页</span>
            <span aria-hidden="true">|</span>
            <span>我的主页</span>
            {/* Narrow band keeps its 5-slot bottom nav, so the homepage
                carries the innovation destination beside the 首页 crumb
                (owner 2026-11-27: frosted capsule, mobile only). */}
            <Link className="home-innovation-pill" href="/innovation">
              创新创业
            </Link>
          </p>
          <h1 className="page-title">
            我的主页
            <br className="title-break" />
            <span className="poster-title-desc">
              <span className="title-dot" aria-hidden="true">•</span>{" "}
              <span className="serif">需要处理的</span>
              <span className="title-group">
                <em className="italic-accent accent-underline">项目</em>、
              </span>
              <span className="serif">积分进度与</span>
              <em className="italic-accent">排名</em>
            </span>
          </h1>
          <div className="quick-links">
            <span className="quick-links-label">本页快捷入口：</span>
            <Link className="quick-link" href="/tasks">
              <span className="quick-dot quick-dot--ochre" aria-hidden="true" /> 浏览项目
            </Link>
            <Link className="quick-link" href="/claims">
              <span className="quick-dot quick-dot--cyan" aria-hidden="true" /> 我的任务
            </Link>
            <Link className="quick-link" href="/claims#claims-history">
              <span className="quick-dot quick-dot--green" aria-hidden="true" /> 历史任务
            </Link>
          </div>
        </div>
        <div className="collage-photo-frame" aria-hidden="true">
          <span className="tape-strip tape-strip--top" />
          <span className="tape-strip tape-strip--bottom" />
          <div className="collage-photo-mat">
            {/* eslint-disable-next-line @next/next/no-img-element -- decorative
                collage crop; next/image adds no value inside the taped mat. */}
            <img src={assetPath("/home/campus-future.jpg")} alt="" loading="lazy" />
          </div>
        </div>
        <div className="torn-edge-wrap" aria-hidden="true">
          <svg viewBox="0 0 1440 36" preserveAspectRatio="none" fill="none">
            <path
              d="M0,18 L32,12 L64,22 L98,10 L132,24 L170,13 L210,21 L248,9 L286,23 L328,14 L365,20 L405,11 L445,24 L488,12 L528,19 L570,8 L612,23 L654,13 L695,21 L738,10 L780,22 L822,12 L864,24 L905,11 L948,20 L990,9 L1034,23 L1076,13 L1118,21 L1160,11 L1202,24 L1245,12 L1288,20 L1330,10 L1372,22 L1410,14 L1440,18 L1440,36 L0,36 Z"
              fill="#FAF8F3"
            />
          </svg>
        </div>
      </div>
      <DashboardView />
    </div>
  );
}
