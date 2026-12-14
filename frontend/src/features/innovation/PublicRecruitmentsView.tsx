"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { EmptyState, SectionError, SectionSkeleton } from "@/components/ui/sectionStates";
import { useSection } from "@/components/ui/useSection";
import { useSession } from "@/features/auth/session";
import { getAuthEpoch } from "@/lib/accessToken";
import { BUSINESS_TIME_CONFIG } from "@/lib/time";
import { isApiError } from "@/lib/errors";
import { recruitmentDateTime } from "./recruitmentPresentation";
import { getPublicRecruitment, getPublicRecruitments, type PublicRecruitmentDto } from "./recruitmentApi";
import { RecruitmentContacts } from "./RecruitmentContacts";
import { CampusFilters, CampusPagination } from "./PublicProjectsView";

/** Only forward the query keys the list endpoint accepts; a stray key such as
 * `selected` on the URL must never reach the API (its filter model forbids
 * extras and answers 422, collapsing the list). */
const LIST_FILTER_KEYS = ["q", "direction", "stage", "beginner_friendly", "recruiting_only", "limit", "offset"] as const;

function listParams(params: URLSearchParams) {
  const next = new URLSearchParams();
  for (const key of LIST_FILTER_KEYS) {
    const value = params.get(key);
    if (value !== null) next.set(key, value);
  }
  return next;
}

function recruitmentDetailHref(id: string) {
  return `/innovation/recruitments/${id}`;
}

function useDebounced(value: string, ms = 250): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export function PublicRecruitmentsView({ id, query = "", compact = false }: { id?: string; query?: string; compact?: boolean }) {
  const { state } = useSession();
  if (state.status !== "authenticated" || state.me.status !== "ACTIVE") return null;
  const key = `${state.me.id}:${getAuthEpoch()}:${id ?? query}`;
  return id ? (
    <RecruitmentDetail key={key} id={id} />
  ) : compact ? (
    <RecruitmentPage key={key} query={query} compact />
  ) : (
    <RecruitmentsWorkspace key={key} query={query} />
  );
}

function RecruitmentsWorkspace({ query }: { query: string }) {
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
    router.replace(`/innovation/recruitments${nextParams.size ? `?${nextParams}` : ""}`);
  }, [keyword, currentQuery, query, router]);
  return (
    <>
      <div className="page-head mentor-head">
        <div className="mentor-head__copy">
          <h1 className="page-title">正在招募</h1>
          <p className="page-subtitle">校内招募由有资格的项目负责人独立发布，免审。</p>
          <p className="field-hint">搜索岗位、项目或方向；筛选可限定阶段与零基础友好。</p>
        </div>
        <div className="mentor-search">
          <label className="field-label" htmlFor="recruitment-head-search">搜索</label>
          <input
            className="input"
            id="recruitment-head-search"
            type="search"
            placeholder="岗位 / 项目 / 方向"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>
      <div className="mentor-browse" data-has-preview={previewId ? "true" : undefined}>
        <section className="section mentor-list" aria-label="招募卡片列表">
          <RecruitmentList key={query} params={params} previewId={previewId} onPreview={setPreviewId} />
        </section>
        <aside className="mentor-preview" aria-label="卡片预览">
          {previewId ? (
            <RecruitmentPreview key={previewId} id={previewId} onClose={() => setPreviewId("")} />
          ) : (
            <div className="mentor-preview__empty">
              <p className="section-title">卡片预览</p>
              <p className="field-hint">点击卡片上的“预览”，在这里快速查看招募信息。</p>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

function RecruitmentList({
  params,
  previewId,
  onPreview,
}: {
  params: URLSearchParams;
  previewId: string;
  onPreview: (id: string) => void;
}) {
  const { state, retry } = useSection(() => getPublicRecruitments(listParams(params)));
  const clean = listParams(params);
  return (
    <section className="section" aria-label="校内招募岗位">
      <CampusFilters
        path="/innovation/recruitments"
        params={clean}
        showRecruitingOnly={false}
        compact
        hideSearch
      />
      {state.status === "loading" ? (
        <SectionSkeleton />
      ) : state.status === "error" ? (
        <SectionError error={state.error} onRetry={retry} />
      ) : (
        <>
          <p className="field-hint" role="status">找到 {state.data.total} 个有效岗位</p>
          {state.data.items.length ? (
            <ul className="mentor-cards">
              {state.data.items.map((item) => (
                <li className="mentor-card" key={item.id}>
                  <h2 className="section-title">{item.content.role_name}</h2>
                  <p className="field-hint">{item.content.project_title} · {item.content.direction} · {item.content.stage}</p>
                  <p className="mentor-card__focus">{item.content.duties}</p>
                  <p className="field-hint">{item.content.headcount} 人 · {item.content.beginner_friendly ? "零基础友好" : "不接受零基础"}</p>
                  <RecruitmentDeadline value={item.content.deadline_at} />
                  <div className="mentor-card__actions">
                    <Button
                      variant="ghost"
                      aria-pressed={previewId === item.id}
                      onClick={() => onPreview(item.id)}
                    >
                      预览
                    </Button>
                    <Button variant="secondary" asChild>
                      <Link href={recruitmentDetailHref(item.id)}>查看详情</Link>
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="暂无符合条件的招募" hint="当前有效且有联系授权的岗位将在这里展示，可以调整筛选或稍后再来。" />
          )}
          <CampusPagination path="/innovation/recruitments" params={clean} offset={state.data.offset} total={state.data.total} />
        </>
      )}
    </section>
  );
}

function RecruitmentPreview({ id, onClose }: { id: string; onClose: () => void }) {
  const { state, retry } = useSection(() => getPublicRecruitment(id));
  return (
    <div className="mentor-preview__inner">
      <Button variant="ghost" className="mentor-preview__back" onClick={onClose}>返回招募列表</Button>
      <p className="field-label">卡片预览</p>
      {state.status === "loading" ? (
        <div role="status" aria-label="正在加载招募详情"><SectionSkeleton /></div>
      ) : state.status === "error" ? (
        <PublicResourceError error={state.error} retry={retry} />
      ) : (
        <RecruitmentPreviewBody item={state.data} />
      )}
    </div>
  );
}

function RecruitmentPreviewBody({ item }: { item: PublicRecruitmentDto }) {
  const content = item.content;
  return (
    <>
      <h2 className="section-title">{content.role_name}</h2>
      <p className="field-hint">{content.project_title} · {content.direction} · {content.stage}</p>
      <p className="ie-draft-excerpt">{content.duties}</p>
      <p className="field-hint">{content.headcount} 人 · {content.beginner_friendly ? "零基础友好" : "不接受零基础"}</p>
      <RecruitmentDeadline value={content.deadline_at} />
      <p className="field-hint">招募内容由负责人独立发布，免审，未经成果核实。</p>
      <Button asChild>
        <Link href={recruitmentDetailHref(item.id)}>查看完整详情</Link>
      </Button>
    </>
  );
}

/** Shared content for the standalone full-page detail (the /innovation/recruitments/[id] route). */
function RecruitmentDetailBody({ item }: { item: PublicRecruitmentDto }) {
  const content = item.content;
  return (
    <>
      <section className="ie-talent-reading" aria-label="招募项目介绍">
        <h2 className="section-title">招募项目介绍</h2>
        <dl className="ie-talent-prose">
          <div><dt className="field-label">所属项目</dt><dd><Link href={`/innovation/projects/${item.project_id}`}>{content.project_title}</Link></dd></div>
          <div><dt className="field-label">方向与阶段</dt><dd>{content.direction} · {content.idea_stage && content.stage !== "创意起步" ? `创意起步（${content.stage}）` : content.stage}</dd></div>
        </dl>
        <p className="ie-review-prose">{content.introduction}</p>
        {content.idea_stage ? (
          <>
            <h3 className="section-title">阶段目标</h3>
            <p className="ie-review-prose">{content.goal}</p>
            <h3 className="section-title">初步方案</h3>
            <p className="ie-review-prose">{content.initial_plan}</p>
          </>
        ) : null}
      </section>
      <section className="ie-talent-reading" aria-label="岗位要求">
        <h2 className="section-title">岗位要求</h2>
        <dl className="ie-talent-prose">
          {([["主要职责", content.duties], ["能力要求", content.requirements], ["时间投入", content.time_commitment]] as const).map(([label, value]) => (
            <div key={label}><dt className="field-label">{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
      </section>
      <RecruitmentContacts key={item.revision_number} item={item} />
    </>
  );
}

/** Standalone full-page detail (the /innovation/recruitments/[id] route). */
function RecruitmentDetail({ id }: { id: string }) {
  const { state, retry } = useSection(() => getPublicRecruitment(id));
  if (state.status === "loading") return <SectionSkeleton />;
  if (state.status === "error") return <PublicResourceError error={state.error} retry={retry} />;
  const item = state.data;
  const content = item.content;
  return (
    <article className="section ie-talent-public mentor-detail" aria-label="校内招募详情">
      <header className="ie-talent-summary">
        <div className="ie-talent-heading">
          <h2 className="page-title">{content.role_name}</h2>
          <span className="ie-talent-state">{content.stage}</span>
        </div>
        <p className="page-subtitle">{content.project_title} · {content.direction}</p>
        <p className="field-hint">正在招募 · 负责人独立发布，免审，未经成果核实</p>
        <p className="page-subtitle">{content.headcount} 人 · {content.beginner_friendly ? "零基础友好" : "不接受零基础"}</p>
        <RecruitmentDeadline value={content.deadline_at} />
      </header>
      <RecruitmentDetailBody item={item} />
    </article>
  );
}

/** Compact embed (e.g. the 创新创业 hub card) — stays a normal list, not split. */
function RecruitmentPage({ query, compact }: { query: string; compact: boolean }) {
  const params = new URLSearchParams(query);
  const { state, retry } = useSection(() => getPublicRecruitments(listParams(params)));
  return <section className="section" aria-label="校内招募岗位">{compact ? <div className="section-head"><h2 className="section-title">正在招募</h2><Link href="/innovation/recruitments">浏览全部招募</Link></div> : <CampusFilters path="/innovation/recruitments" params={params} showRecruitingOnly={false} />}{state.status === "loading" ? <SectionSkeleton /> : state.status === "error" ? <SectionError error={state.error} onRetry={retry} /> : <>{state.data.items.length ? <RecruitmentRows items={state.data.items} /> : <EmptyState title="暂无符合条件的招募" hint="当前有效且有联系授权的岗位将在这里展示，可以调整筛选或稍后再来。" />}{!compact ? <CampusPagination path="/innovation/recruitments" params={params} offset={state.data.offset} total={state.data.total} /> : null}</>}</section>;
}

export function RecruitmentRows({ items }: { items: PublicRecruitmentDto[] }) {
  return <ul className="ie-draft-list">{items.map((item) => <li className="ie-draft-row" key={item.id}><div className="ie-draft-copy"><h3 className="section-title"><Link href={`/innovation/recruitments/${item.id}`}>{item.content.role_name}</Link></h3><p>{item.content.project_title} · {item.content.direction} · {item.content.stage}</p><p>{item.content.headcount} 人 · {item.content.beginner_friendly ? "零基础友好" : "不接受零基础"}</p><RecruitmentDeadline value={item.content.deadline_at} /><p className="ie-draft-excerpt">{item.content.duties}</p><p className="field-hint">招募内容由负责人独立发布，免审，未经成果核实。</p></div></li>)}</ul>;
}

function RecruitmentDeadline({ value }: { value: string | null }) {
  return <p className="field-hint">{value ? <>截止：<time dateTime={value}>{recruitmentDateTime(value)}</time>（{BUSINESS_TIME_CONFIG.timeZone}）</> : "无截止日期 · 负责人每 30 天收到确认提醒"}</p>;
}

export function PublicResourceError({ error, retry }: { error: unknown; retry: () => void }) {
  return isApiError(error) && error.status === 404 ? <p className="alert alert-error" role="alert">内容不存在或已停止校内展示，请返回列表查看当前有效内容。</p> : <SectionError error={error} onRetry={retry} />;
}
