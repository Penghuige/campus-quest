"use client";

import type { MouseEvent, ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import { assetPath } from "@/lib/assetPath";
import { enterLogin } from "@/lib/pageHandoff";

type EntryHandler = (event: MouseEvent<HTMLAnchorElement>) => void;

const ARROW_PATH = "M5 12h14M13 6l6 6-6 6";

function ArrowIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ARROW_PATH} />
    </svg>
  );
}

function CrestIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3L3 7.5L12 12L21 7.5L12 3Z" />
      <path d="M6 10.5V16.5C6 18.5 8.7 20 12 20C15.3 20 18 18.5 18 16.5V10.5" />
      <circle cx="12" cy="14" r="1.3" fill="currentColor" />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="7" cy="7" r="2.6" />
      <circle cx="17" cy="7" r="2.6" />
      <circle cx="7" cy="17" r="2.6" />
      <circle cx="17" cy="17" r="2.6" />
    </svg>
  );
}

type Tone = "mint" | "cyan" | "ochre" | "ink" | "stone";

interface InfoCardProps {
  tag: string;
  tagTone: Tone;
  meta: string;
  avatar: string;
  avatarTone: Tone;
  title: string;
  desc: string;
  foot: string;
  action: string;
  accent: Tone;
  onEntry: EntryHandler;
}

function InfoCard({
  tag,
  tagTone,
  meta,
  avatar,
  avatarTone,
  title,
  desc,
  foot,
  action,
  accent,
  onEntry,
}: InfoCardProps) {
  return (
    <article className="ov-glass ov-pool-card">
      <div className="ov-pool-head">
        <span className="ov-tag" data-tone={tagTone}>
          {tag}
        </span>
        <span className="ov-pool-meta">{meta}</span>
      </div>
      <div className="ov-pool-body">
        <span className="ov-avatar" data-tone={avatarTone} aria-hidden="true">
          {avatar}
        </span>
        <div className="ov-pool-copy">
          <p className="ov-pool-title">{title}</p>
          <p className="ov-pool-desc">{desc}</p>
        </div>
      </div>
      <div className="ov-pool-foot" data-tone={accent}>
        <span>{foot}</span>
        <a href="/login" onClick={onEntry}>
          {action}
        </a>
      </div>
    </article>
  );
}

interface BrowseCardProps {
  title: string;
  desc: string;
  cta: string;
  tone: "mint" | "cyan" | "ochre";
  onEntry: EntryHandler;
}

function BrowseCard({ title, desc, cta, tone, onEntry }: BrowseCardProps) {
  return (
    <article className="ov-glass ov-browse" data-tone={tone}>
      <p className="ov-browse-title">{title}</p>
      <p className="ov-browse-desc">{desc}</p>
      <a className="ov-browse-cta" data-tone={tone} href="/login" onClick={onEntry}>
        {cta} →
      </a>
    </article>
  );
}

interface WorkCardProps {
  tag: string;
  meta: string;
  title: string;
  progress: string;
  foot: string;
  action: string;
  onEntry: EntryHandler;
}

function WorkCard({ tag, meta, title, progress, foot, action, onEntry }: WorkCardProps) {
  return (
    <article className="ov-glass ov-work-card">
      <div className="ov-pool-head">
        <span className="ov-tag" data-tone="mint">
          {tag}
        </span>
        <span className="ov-pool-meta">{meta}</span>
      </div>
      <h3 className="ov-work-title">{title}</h3>
      <div className="ov-progress ov-work-progress" aria-hidden="true">
        <span style={{ width: progress }} />
      </div>
      <div className="ov-pool-foot" data-tone="mint">
        <span>{foot}</span>
        <a href="/login" onClick={onEntry}>
          {action}
        </a>
      </div>
    </article>
  );
}

interface MegaTileProps {
  variant: 1 | 2 | 3 | 4;
  tone: "paper" | "mint" | "cyan" | "stone";
  ribbon: string;
  watermark: string;
  watermarkTone: Tone;
  label: string;
  ariaLabel: string;
  title: ReactNode;
  links: string[];
  onEntry: EntryHandler;
}

function MegaTile({
  variant,
  tone,
  ribbon,
  watermark,
  watermarkTone,
  label,
  ariaLabel,
  title,
  links,
  onEntry,
}: MegaTileProps) {
  return (
    <article className="ov-mega-tile" data-tone={tone} data-variant={variant}>
      <span className="ov-ribbon" aria-hidden="true">
        {ribbon}
      </span>
      <span className="ov-watermark" data-tone={watermarkTone} aria-hidden="true">
        {watermark}
      </span>
      <div className="ov-mega-main">
        <span className="ov-vlabel" aria-hidden="true">
          {label}
        </span>
        <div className="ov-mega-row">
          <a className="ov-circle-arrow" href="/login" onClick={onEntry} aria-label={ariaLabel}>
            <ArrowIcon />
          </a>
          <h3 className="ov-mega-title">{title}</h3>
        </div>
      </div>
      <div className="ov-mega-links">
        {links.map((link) => (
          <a key={link} href="/login" onClick={onEntry}>
            {link}
          </a>
        ))}
      </div>
    </article>
  );
}

/**
 * The public poster overview (owner 2026-12-06). It is a static collage
 * translated from the owner's mockup: no backend reads, and every entry
 * hands over to /login through the shared covered navigation so the
 * login poster stays on screen across the document swap.
 */
export function OverviewStage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const onEntry = useCallback<EntryHandler>((event) => {
    event.preventDefault();
    void enterLogin();
  }, []);

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    menuButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    closeButtonRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [menuOpen, closeMenu]);

  return (
    <div className="overview-poster">
      <header className="ov-topbar">
        <div className="ov-topbar-inner">
          <a className="ov-brand" href="/login" onClick={onEntry}>
            <span className="ov-brand-mark" aria-hidden="true">
              <CrestIcon />
            </span>
            <span className="ov-brand-text">
              <span className="ov-brand-name">智汇华师</span>
              <span className="ov-brand-sub">SCNU · 功能预览</span>
            </span>
          </a>
          <div className="ov-topbar-actions">
            <a className="ov-top-login" href="/login" onClick={onEntry}>
              登录
            </a>
            <a className="ov-top-signup" href="/register">
              注册学生账号
            </a>
            <button
              ref={menuButtonRef}
              type="button"
              className="ov-icon-btn ov-menu-btn"
              aria-label="展开导航菜单"
              aria-expanded={menuOpen}
              aria-controls="ov-mega"
              onClick={() => setMenuOpen(true)}
            >
              <GridIcon />
            </button>
          </div>
        </div>
      </header>

      <div
        id="ov-mega"
        className="ov-mega"
        data-open={menuOpen ? "true" : "false"}
        aria-hidden={!menuOpen}
        inert={!menuOpen}
      >
        <button
          ref={closeButtonRef}
          type="button"
          className="ov-mega-close"
          onClick={closeMenu}
        >
          <span>关闭菜单</span>
          <span aria-hidden="true">×</span>
        </button>
        <div className="ov-mega-inner">
          <p className="ov-mega-note">功能预览：以下入口为界面示意，点击后前往登录</p>
          <MegaTile
            variant={1}
            tone="paper"
            ribbon="EXPLORE PROJECTS • 领取项目 • EXPLORE PROJECTS"
            watermark="项目"
            watermarkTone="ochre"
            label="• PROJECT CENTER"
            ariaLabel="进入项目大厅"
            title={
              <>
                <span className="ov-strong">项目</span> •{" "}
                <span className="ov-serif">发现并领取</span>{" "}
                <span className="ov-italic">校园实践</span>
              </>
            }
            links={["项目大厅", "待处理项目", "创新创业"]}
            onEntry={onEntry}
          />
          <MegaTile
            variant={2}
            tone="mint"
            ribbon="POINTS & REWARDS • 积分奖励 • POINTS & REWARDS"
            watermark="积分"
            watermarkTone="mint"
            label="• EARN & REDEEM"
            ariaLabel="进入积分商城"
            title={
              <>
                <span className="ov-strong">积分</span> •{" "}
                <span className="ov-serif">攒积分兑换</span>{" "}
                <span className="ov-italic">专属好礼</span>
              </>
            }
            links={["积分商城", "排行榜", "我的积分明细"]}
            onEntry={onEntry}
          />
          <MegaTile
            variant={3}
            tone="cyan"
            ribbon="INNOVATION LAB • 创新创业 • INNOVATION LAB"
            watermark="创新"
            watermarkTone="cyan"
            label="• CREATE & TEST"
            ariaLabel="进入创新创业"
            title={
              <>
                <span className="ov-strong">创新</span> •{" "}
                <span className="ov-serif">校园文创与</span>{" "}
                <span className="ov-italic">项目孵化</span>
              </>
            }
            links={["文创用户调研", "双创项目库", "实训工具"]}
            onEntry={onEntry}
          />
          <MegaTile
            variant={4}
            tone="stone"
            ribbon="MY PROFILE & NOTICES • 我的主页 • MY PROFILE"
            watermark="我的"
            watermarkTone="ink"
            label="• GET PLUGGED IN"
            ariaLabel="进入我的主页"
            title={
              <>
                <span className="ov-strong">我的</span> •{" "}
                <span className="ov-serif">个人进度与</span>{" "}
                <span className="ov-italic">消息通知</span>
              </>
            }
            links={["我的主页", "通知中心", "账号设置"]}
            onEntry={onEntry}
          />
        </div>
      </div>

      <main inert={menuOpen} aria-hidden={menuOpen}>
        <div className="ov-preview-banner" role="note" aria-label="功能预览说明">
          <div className="ov-container ov-preview-banner-inner">
            <span className="ov-preview-badge">功能预览</span>
            <p>以下为界面示意，数据为演示内容；内容入口点击后将前往登录，新用户可直接注册学生账号。</p>
          </div>
        </div>
        <section className="ov-hero" aria-label="我的主页界面预览">
          <span className="ov-halftone" aria-hidden="true" />
          <div className="ov-container ov-hero-grid">
            <div className="ov-hero-copy">
              <p className="ov-breadcrumb">
                <span className="ov-crumb-current">首页</span>
                <span aria-hidden="true">|</span>
                <span>我的主页（预览）</span>
              </p>
              <h1 className="ov-title">
                我的主页 <span className="ov-dot">•</span>{" "}
                <span className="ov-serif">需要处理的</span>
                <em className="ov-italic ov-accent-underline">项目</em>、
                <br className="ov-title-break" />
                <span className="ov-serif">积分进度与</span>
                <em className="ov-italic">排名</em>
              </h1>
              <div className="ov-hero-ctas">
                <a className="ov-cta ov-cta--login" href="/login" onClick={onEntry}>
                  登录平台
                  <ArrowIcon />
                </a>
                <a className="ov-hero-signup" href="/register">
                  注册学生账号
                </a>
              </div>
              <div className="ov-quick">
                <span className="ov-quick-label">快捷入口（界面示意，点击前往登录）：</span>
                <a className="ov-quick-link" href="/login" onClick={onEntry}>
                  <span className="ov-quick-dot" data-tone="ochre" aria-hidden="true" />
                  领取第一个项目
                </a>
                <a className="ov-quick-link" href="/login" onClick={onEntry}>
                  <span className="ov-quick-dot" data-tone="mint" aria-hidden="true" />
                  进行中 · 最早截止
                </a>
                <a className="ov-quick-link" href="/login" onClick={onEntry}>
                  <span className="ov-quick-dot" data-tone="cyan" aria-hidden="true" />
                  积分明细与兑换
                </a>
              </div>
            </div>
            <div className="ov-photo-frame">
              <span className="ov-tape ov-tape--top" aria-hidden="true" />
              <span className="ov-tape ov-tape--bottom" aria-hidden="true" />
              <div className="ov-photo-mat">
                {/* eslint-disable-next-line @next/next/no-img-element -- decorative
                    collage crop; next/image adds no value inside the taped mat. */}
                <img src={assetPath("/home/campus-future.jpg")} alt="华师校园 · FUTURE 雕塑" />
              </div>
            </div>
          </div>
        </section>

        <section className="ov-container ov-section" aria-label="我的项目">
          <div className="ov-board-head">
            <span className="ov-board-eyebrow">FEATURED PROJECTS</span>
            <span className="ov-board-dot" aria-hidden="true" />
            <span className="ov-board-count">我的项目 · 共 3 项待办与进行中</span>
          </div>

          <article className="ov-tile ov-step-one">
            <span className="ov-ribbon" aria-hidden="true">
              STEP 01 • 领取项目 • STEP 01
            </span>
            <span className="ov-watermark" data-tone="ochre" aria-hidden="true">
              项目
            </span>
            <div className="ov-step-inner">
              <div className="ov-step-copy">
                <span className="ov-pill" data-tone="ochre">
                  <span className="ov-pill-dot" aria-hidden="true" />
                  接新项目
                </span>
                <h2 className="ov-step-title">
                  <span className="ov-strong">领取第一个项目，</span>
                  <em className="ov-italic">开始攒积分</em>
                </h2>
                <p className="ov-muted">完成项目获取积分，兑换校园文创与专属奖励</p>
              </div>
              <a className="ov-cta" data-tone="ochre" href="/login" onClick={onEntry}>
                浏览项目
                <ArrowIcon />
              </a>
            </div>
          </article>

          <div className="ov-task-grid">
            <article className="ov-tile ov-task-tile">
              <span className="ov-ribbon" aria-hidden="true">
                PROGRESS · 进行中 · PROGRESS
              </span>
              <span className="ov-pill" data-tone="paper">
                <span className="ov-pill-dot" data-tone="mint" aria-hidden="true" />
                进行中 · 最近更新
              </span>
              <h3 className="ov-task-title">【演示】华师印象文创手账项目</h3>
              <p className="ov-task-meta">下一里程碑 12月11日 · 还剩 7 天 13 小时</p>
              <div className="ov-progress" aria-hidden="true">
                <span style={{ width: "62%" }} />
              </div>
              <div className="ov-task-foot">
                <a className="ov-chip" href="/login" onClick={onEntry}>
                  <span className="ov-chip-dot" aria-hidden="true">
                    <ArrowIcon />
                  </span>
                  继续推进
                </a>
              </div>
            </article>

            <article className="ov-tile ov-task-tile">
              <span className="ov-ribbon" aria-hidden="true">
                RECRUITING · 招募中 · RECRUITING
              </span>
              <span className="ov-pill" data-tone="paper">
                <span className="ov-pill-dot" data-tone="ochre" aria-hidden="true" />
                招募中
              </span>
              <h3 className="ov-task-title">【演示】校园文创消费调研项目</h3>
              <p className="ov-task-meta">计划 12月11日 启动 · 已招 4 / 6 人</p>
              <div className="ov-task-foot ov-task-foot--split">
                <span className="ov-task-reward">
                  预计奖励 <strong>+180</strong> 积分
                </span>
                <a className="ov-chip" href="/login" onClick={onEntry}>
                  <span className="ov-chip-dot" aria-hidden="true">
                    <ArrowIcon />
                  </span>
                  加入项目
                </a>
              </div>
            </article>
          </div>
        </section>

        <section className="ov-container ov-section" aria-label="积分、排名与通知">
          <div className="ov-stats">
            <article className="ov-glass ov-stat-card">
              <div className="ov-card-head">
                <span className="ov-card-label">积分与荣誉</span>
                <a
                  className="ov-circle-arrow ov-circle-arrow--ink"
                  href="/login"
                  onClick={onEntry}
                  aria-label="查看积分明细"
                >
                  <ArrowIcon />
                </a>
              </div>
              <p className="ov-score">
                <span className="ov-score-num">60</span>
                <span className="ov-score-unit">分</span>
              </p>
              <p className="ov-hint">累计获得 · 本月 +20</p>
              <div className="ov-progress" aria-hidden="true">
                <span style={{ width: "45%" }} />
              </div>
              <div className="ov-card-foot">
                <span>积分明细（30 分钟前更新）</span>
                <span>可兑换 →</span>
              </div>
            </article>

            <article className="ov-glass ov-stat-card">
              <div className="ov-card-head">
                <span className="ov-card-label">本月排名</span>
                <a
                  className="ov-circle-arrow"
                  data-tone="ochre"
                  href="/login"
                  onClick={onEntry}
                  aria-label="查看本月排名"
                >
                  <ArrowIcon />
                </a>
              </div>
              <div className="ov-empty">
                <p>本月暂无排名</p>
                <p className="ov-empty-hint">完成项目后将自动计入本月排行榜</p>
              </div>
            </article>

            <article className="ov-glass ov-stat-card">
              <div className="ov-card-head">
                <span className="ov-card-label">最新通知</span>
                <a
                  className="ov-circle-arrow ov-circle-arrow--ink"
                  href="/login"
                  onClick={onEntry}
                  aria-label="查看通知中心"
                >
                  <ArrowIcon />
                </a>
              </div>
              <div className="ov-empty">
                <p>暂无通知</p>
                <p className="ov-empty-hint">有新动态会在这里提醒你</p>
              </div>
            </article>
          </div>
        </section>

        <section className="ov-section" aria-label="导师库">
          <div className="ov-container">
            <p className="ov-eyebrow" data-tone="mint">
              MENTOR LIBRARY
            </p>
            <h2 className="ov-section-title">导师库</h2>
            <span className="ov-rule" data-tone="mint" aria-hidden="true" />
            <p className="ov-section-desc">教育技术、文化创意等领域导师，可指导课题与工作坊</p>
          </div>
          <div className="ov-container ov-pool-grid">
            <InfoCard
              tag="教育技术"
              tagTone="mint"
              meta="可指导课题"
              avatar="林"
              avatarTone="mint"
              title="林明远 教授"
              desc="智慧课堂与学习分析"
              foot="在带课题 3 项"
              action="查看 →"
              accent="mint"
              onEntry={onEntry}
            />
            <InfoCard
              tag="文化创意"
              tagTone="mint"
              meta="工作坊导师"
              avatar="周"
              avatarTone="ink"
              title="周清禾 副教授"
              desc="校园文创与视觉叙事"
              foot="本月工作坊 2 场"
              action="查看 →"
              accent="mint"
              onEntry={onEntry}
            />
            <BrowseCard
              title="浏览全部导师"
              desc="按学院 / 研究方向筛选"
              cta="进入导师库"
              tone="mint"
              onEntry={onEntry}
            />
          </div>
        </section>

        <section className="ov-section" aria-label="人才库">
          <div className="ov-container">
            <p className="ov-eyebrow" data-tone="cyan">
              TALENT POOL
            </p>
            <h2 className="ov-section-title">人才库</h2>
            <span className="ov-rule" data-tone="cyan" aria-hidden="true" />
            <p className="ov-section-desc">按能力与合作意向寻找同学</p>
          </div>
          <div className="ov-container ov-pool-grid">
            <InfoCard
              tag="产品与交互"
              tagTone="cyan"
              meta="可组队"
              avatar="陈"
              avatarTone="cyan"
              title="陈子涵"
              desc="UI 设计 · 调研策划"
              foot="参与项目 2 个"
              action="联系 →"
              accent="cyan"
              onEntry={onEntry}
            />
            <InfoCard
              tag="全栈开发"
              tagTone="cyan"
              meta="可组队"
              avatar="苏"
              avatarTone="cyan"
              title="苏朗然"
              desc="前端工程 · 数据可视化"
              foot="参与项目 1 个"
              action="联系 →"
              accent="cyan"
              onEntry={onEntry}
            />
            <BrowseCard
              title="浏览全部同学"
              desc="按技能 / 合作意向筛选"
              cta="进入人才库"
              tone="cyan"
              onEntry={onEntry}
            />
          </div>
        </section>

        <section className="ov-section" aria-label="项目库">
          <div className="ov-container">
            <p className="ov-eyebrow" data-tone="ochre">
              PROJECT LIBRARY
            </p>
            <h2 className="ov-section-title">项目库</h2>
            <span className="ov-rule" data-tone="ochre" aria-hidden="true" />
            <p className="ov-section-desc">浏览已发布成果，或加入招募中的孵化项目</p>
          </div>
          <div className="ov-container ov-pool-grid">
            <InfoCard
              tag="孵化中"
              tagTone="ochre"
              meta="招募成员"
              avatar="星"
              avatarTone="ochre"
              title="星火文创手账计划"
              desc="负责人：许嘉禾 · 缺设计"
              foot="已招 4 / 6 人"
              action="详情 →"
              accent="ochre"
              onEntry={onEntry}
            />
            <InfoCard
              tag="已结项"
              tagTone="stone"
              meta="成果展示"
              avatar="邮"
              avatarTone="stone"
              title="华师印象明信片企划"
              desc="已产出 3 套设计稿"
              foot="浏览成果"
              action="详情 →"
              accent="ochre"
              onEntry={onEntry}
            />
            <BrowseCard
              title="发布我的项目"
              desc="发起课题 · 招募队友 · 记录进展"
              cta="新建项目"
              tone="ochre"
              onEntry={onEntry}
            />
          </div>
        </section>

        <section className="ov-section ov-section--last" aria-label="校内成果">
          <div className="ov-container">
            <p className="ov-eyebrow" data-tone="ochre-deep">
              CAMPUS WORKS
            </p>
            <h2 className="ov-section-title">校内成果</h2>
            <span className="ov-rule" data-tone="ochre-deep" aria-hidden="true" />
            <p className="ov-section-desc">了解项目进展与已提交作品</p>
          </div>
          <div className="ov-container ov-pool-grid">
            <WorkCard
              tag="已提交"
              meta="视觉设计"
              title="华师印象 · 明信片视觉设计稿"
              progress="88%"
              foot="获赞 132"
              action="查看作品 →"
              onEntry={onEntry}
            />
            <WorkCard
              tag="进行中"
              meta="调研报告"
              title="校园文创消费习惯调研报告"
              progress="46%"
              foot="问卷回收 268 份"
              action="查看进展 →"
              onEntry={onEntry}
            />
            <WorkCard
              tag="已展示"
              meta="小程序原型"
              title="「第二课堂」活动打卡原型"
              progress="100%"
              foot="展评开放投票"
              action="查看作品 →"
              onEntry={onEntry}
            />
          </div>
        </section>
      </main>
    </div>
  );
}
