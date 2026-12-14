"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { EmptyState, SectionError, SectionSkeleton } from "@/components/ui/sectionStates";
import { useSection } from "@/components/ui/useSection";
import { useSession } from "@/features/auth/session";
import { getAuthEpoch } from "@/lib/accessToken";
import { getPublicProject, getPublicProjects } from "./recruitmentApi";
import { RecruitmentRows, PublicResourceError } from "./PublicRecruitmentsView";

const BROWSE_KEY = "cq:ie:projects:browse";

type ProjectDetailData = Awaited<ReturnType<typeof getPublicProject>>;

function useDebounced(value: string, ms = 250): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export function PublicProjectsView({
  id,
  query = "",
  basePath = "/innovation/projects",
}: {
  id?: string;
  query?: string;
  basePath?: string;
}) {
  const { state } = useSession();
  if (state.status !== "authenticated" || state.me.status !== "ACTIVE") return null;
  const key = `${state.me.id}:${getAuthEpoch()}`;
  return id ? (
    <ProjectDetail key={`${key}:${id}:${query}`} id={id} query={query} basePath={basePath} />
  ) : (
    <ProjectsWorkspace key={key} query={query} basePath={basePath} />
  );
}

/** Where the list lives once `selected` and the panel offsets are stripped. */
const LIST_FILTER_KEYS = ["q", "direction", "stage", "beginner_friendly", "recruiting_only", "limit", "offset"] as const;

/** Only forward the query keys the list endpoint accepts; a stray key such as
 * `selected` on the URL must never reach the API (its filter model forbids
 * extras and answers 422, collapsing the list). */
function listParams(params: URLSearchParams) {
  const next = new URLSearchParams();
  for (const key of LIST_FILTER_KEYS) {
    const value = params.get(key);
    if (value !== null) next.set(key, value);
  }
  return next;
}

function projectDetailHref(params: URLSearchParams, id: string, basePath: string) {
  const next = listParams(params);
  return `${basePath}/${id}${next.size ? `?${next}` : ""}`;
}

function ProjectsWorkspace({ query, basePath }: { query: string; basePath: string }) {
  const router = useRouter();
  const params = new URLSearchParams(query);
  const [previewId, setPreviewId] = useState("");
  const [search, setSearch] = useState(() => params.get("q") ?? "");
  const keyword = useDebounced(search);
  const currentQuery = params.get("q") ?? "";
  useEffect(() => {
    const next = keyword.trim();
    if (next === currentQuery) return;
    const nextParams = new URLSearchParams(query);
    if (next) nextParams.set("q", next); else nextParams.delete("q");
    nextParams.delete("offset");
    router.replace(`${basePath}${nextParams.size ? `?${nextParams}` : ""}`);
  }, [basePath, keyword, currentQuery, query, router]);
  return (
    <>
      <div className="page-head mentor-head">
        <div className="mentor-head__copy">
          <h1 className="page-title">项目库</h1>
          <p className="page-subtitle">浏览已核实成果及负责人独立发布的招募项目。</p>
          <p className="field-hint">搜索标题、方向或阶段；高级筛选可限定招募状态。</p>
        </div>
        <div className="mentor-search">
          <label className="field-label" htmlFor="project-head-search">搜索</label>
          <input
            className="input"
            id="project-head-search"
            type="search"
            placeholder="项目标题 / 方向 / 阶段"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>
      <div className="mentor-browse" data-has-preview={previewId ? "true" : undefined}>
        <section className="section mentor-list" aria-label="项目卡片列表">
          <ProjectList key={query} params={params} previewId={previewId} onPreview={setPreviewId} basePath={basePath} />
        </section>
        <aside className="mentor-preview" aria-label="卡片预览">
          {previewId ? (
            <ProjectPreview key={previewId} id={previewId} params={params} basePath={basePath} onClose={() => setPreviewId("")} />
          ) : (
            <div className="mentor-preview__empty">
              <p className="section-title">卡片预览</p>
              <p className="field-hint">点击卡片上的“预览”，在这里快速查看项目信息。</p>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

function ProjectList({
  params,
  previewId,
  onPreview,
  basePath,
}: {
  params: URLSearchParams;
  previewId: string;
  onPreview: (id: string) => void;
  basePath: string;
}) {
  const clean = listParams(params);
  const { state, retry } = useSection(() => getPublicProjects(clean));
  return (
    <section className="section" aria-label="校内项目列表">
      <CampusFilters path={basePath} params={clean} compact hideSearch onClear={() => sessionStorage.removeItem(BROWSE_KEY)} />
      {state.status === "loading" ? (
        <SectionSkeleton />
      ) : state.status === "error" ? (
        <SectionError error={state.error} onRetry={retry} />
      ) : (
        <>
          <p className="field-hint" role="status">找到 {state.data.total} 个项目</p>
          {state.data.items.length ? (
            <ul className="mentor-cards">
              {state.data.items.map((item) => (
                <li className="mentor-card" key={item.id}>
                  <h2 className="section-title">{item.title}</h2>
                  <p className="field-hint">{item.direction} · {item.stage}</p>
                  <p className="mentor-card__focus">{item.summary}</p>
                  <p className="field-hint">介绍来源：{item.source_kind === "ACHIEVEMENT" ? "已核实成果版本" : "负责人发布的招募版本（免审）"} · {item.achievement_count} 份成果 · {item.recruitment_count} 个有效岗位</p>
                  <div className="mentor-card__actions">
                    <Button
                      variant="ghost"
                      aria-pressed={previewId === item.id}
                      onClick={() => onPreview(item.id)}
                    >
                      预览
                    </Button>
                    <Button variant="secondary" asChild>
                      <Link href={projectDetailHref(params, item.id, basePath)}>查看详情</Link>
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="暂无符合条件的项目" hint="已核实成果或有效招募项目将在这里展示。" />
          )}
          <CampusPagination path={basePath} params={clean} offset={state.data.offset} total={state.data.total} />
        </>
      )}
    </section>
  );
}

function ProjectPreview({ id, params, basePath, onClose }: { id: string; params: URLSearchParams; basePath: string; onClose: () => void }) {
  const { state, retry } = useSection(() => getPublicProject(id));
  return (
    <div className="mentor-preview__inner">
      <Button variant="ghost" className="mentor-preview__back" onClick={onClose}>返回项目列表</Button>
      <p className="field-label">卡片预览</p>
      {state.status === "loading" ? (
        <SectionSkeleton />
      ) : state.status === "error" ? (
        <PublicResourceError error={state.error} retry={retry} />
      ) : (
        <ProjectPreviewBody data={state.data} params={params} basePath={basePath} />
      )}
    </div>
  );
}

function ProjectPreviewBody({ data, params, basePath }: { data: ProjectDetailData; params: URLSearchParams; basePath: string }) {
  const { project, achievements } = data;
  return (
    <>
      <h2 className="section-title">{project.title}</h2>
      <p className="field-hint">{project.direction} · {project.stage}</p>
      <p className="ie-draft-excerpt">{project.summary}</p>
      <p className="field-hint">介绍来源：{project.source_kind === "ACHIEVEMENT" ? "已核实成果版本" : "负责人发布的招募版本（免审）"}</p>
      <dl className="ie-talent-prose">
        <div><dt className="field-label">已核实成果</dt><dd>{achievements.total} 项</dd></div>
        <div><dt className="field-label">正在招募</dt><dd>{project.recruitment_count} 个有效岗位</dd></div>
      </dl>
      {achievements.items.length ? (
        <ul className="ie-draft-list">
          {achievements.items.slice(0, 3).map((item) => (
            <li className="ie-draft-row" key={item.id}><p>{item.achievement.title}</p></li>
          ))}
        </ul>
      ) : null}
      <Button asChild>
        <Link href={projectDetailHref(params, project.id, basePath)}>查看完整详情</Link>
      </Button>
    </>
  );
}

function ProjectDetail({ id, query, basePath }: { id: string; query: string; basePath: string }) {
  const params = new URLSearchParams(query);
  const { state, retry } = useSection(() => getPublicProject(id, params));
  if (state.status === "loading") return <SectionSkeleton />;
  if (state.status === "error") return <PublicResourceError error={state.error} retry={retry} />;
  const { project, achievements, recruitments } = state.data;
  return (
    <article className="section ie-talent-public mentor-detail" aria-label="校内项目详情">
      <header className="ie-talent-summary">
        <div className="ie-talent-heading">
          <h2 className="page-title">{project.title}</h2>
          <span className="ie-talent-state">{project.stage}</span>
        </div>
        <p className="page-subtitle">{project.direction} · {project.stage}</p>
        <p className="field-hint">介绍来源：{project.source_kind === "ACHIEVEMENT" ? "已核实成果版本" : "负责人发布的招募版本（免审）"}</p>
      </header>
      <ProjectDetailSections
        data={state.data}
        achievementPager={<CampusPagination path={`${basePath}/${id}`} params={params} offset={achievements.offset} total={achievements.total} keyName="achievement_offset" label="项目成果分页" />}
        recruitmentPager={<CampusPagination path={`${basePath}/${id}`} params={params} offset={recruitments.offset} total={recruitments.total} keyName="recruitment_offset" label="项目招募分页" />}
      />
    </article>
  );
}

function ProjectDetailSections({ data, achievementPager, recruitmentPager }: {
  data: ProjectDetailData;
  achievementPager: ReactNode;
  recruitmentPager: ReactNode;
}) {
  const { project, achievements, recruitments } = data;
  return (
    <>
      <section className="ie-talent-reading" aria-label="项目概述">
        <h2 className="section-title">项目概述</h2>
        <p className="ie-review-prose">{project.summary}</p>
        <dl className="ie-talent-prose">
          <div><dt className="field-label">已核实成果</dt><dd>{achievements.total} 项</dd></div>
          <div><dt className="field-label">正在招募</dt><dd>{recruitments.total} 个有效岗位</dd></div>
        </dl>
      </section>
      <section className="ie-talent-reading" aria-label="项目已核实成果">
        <h2 className="section-title">已核实成果</h2>
        {achievements.items.length ? (
          <ul className="ie-draft-list">
            {achievements.items.map((item) => (
              <li key={item.id} className="ie-draft-row">
                <div className="ie-draft-copy">
                  <h3 className="section-title"><Link href={`/innovation/achievements/${item.id}`}>{item.achievement.title}</Link></h3>
                  <p className="ie-draft-excerpt">{item.achievement.description}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : <EmptyState title="暂无已核实成果" hint="招募无需依赖已核实成果。" />}
        {achievementPager}
      </section>
      <section className="ie-talent-reading" aria-label="项目正在招募">
        <h2 className="section-title">正在招募</h2>
        {recruitments.items.length ? <RecruitmentRows items={recruitments.items} /> : <EmptyState title="暂无有效招募" hint="已关闭或截止的岗位不会展示。" />}
        {recruitmentPager}
      </section>
    </>
  );
}

export function CampusFilters({ path, params, showRecruitingOnly = true, compact = false, hideSearch = false, onClear }: { path: string; params: URLSearchParams; showRecruitingOnly?: boolean; compact?: boolean; hideSearch?: boolean; onClear?: () => void }) {
  const selected = params.get("selected");
  const fields = ([["q", "搜索"], ["direction", "方向"], ["stage", "阶段"]] as const).filter(([key]) => !(hideSearch && key === "q"));
  const form = (
    <form method="get" action={path} className="form ie-draft-form" aria-label="校内浏览筛选">
      {selected ? <input type="hidden" name="selected" value={selected} /> : null}
      {fields.map(([key, label]) => (
        <div className="field" key={key}>
          <label className="field-label" htmlFor={`filter-${key}`}>{label}</label>
          <input className="input" id={`filter-${key}`} name={key} defaultValue={params.get(key) ?? ""} maxLength={key === "stage" ? 80 : 120} />
        </div>
      ))}
      <div className="field">
        <label className="field-label" htmlFor="filter-beginner">零基础友好</label>
        <select className="input" id="filter-beginner" name="beginner_friendly" defaultValue={params.get("beginner_friendly") ?? ""}>
          <option value="">不限</option>
          <option value="true">是</option>
          <option value="false">否</option>
        </select>
      </div>
      {showRecruitingOnly ? <label className="field-label"><input type="checkbox" name="recruiting_only" value="true" defaultChecked={params.get("recruiting_only") === "true"} /> 仅看正在招募</label> : null}
      <div className="ie-draft-actions">
        <button type="submit" className="btn btn-primary">筛选</button>
        <Link href={path} onClick={onClear}>清除筛选</Link>
      </div>
    </form>
  );
  if (!compact) return form;
  const activeKeys = (["q", "direction", "stage", "beginner_friendly", "recruiting_only"] as const).filter((key) => !(hideSearch && key === "q"));
  const active = activeKeys.filter((key) => {
    const value = params.get(key);
    return value !== null && value !== "";
  }).length;
  return (
    <details className="ie-split__filters">
      <summary>高级筛选{active ? ` · 已设 ${active} 项` : ""}</summary>
      {form}
    </details>
  );
}

export function CampusPagination({ path, params, offset, total, keyName = "offset", label = "校内浏览分页" }: { path: string; params: URLSearchParams; offset: number; total: number; keyName?: string; label?: string }) {
  function href(next: number) { const query = new URLSearchParams(params); query.set(keyName, String(next)); return `${path}?${query}`; }
  return <nav className="ie-draft-actions" aria-label={label}>{offset > 0 ? <Link href={href(Math.max(0, offset - 20))}>上一页</Link> : null}<span className="field-hint">第 {Math.floor(offset / 20) + 1} 页 · 共 {total} 项</span>{offset + 20 < total ? <Link href={href(offset + 20)}>下一页</Link> : null}</nav>;
}
