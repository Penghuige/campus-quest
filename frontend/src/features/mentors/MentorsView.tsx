"use client";

/**
 * 导师库卡片流（owner 2026-12-06, backend pass).
 *
 * Layout follows the owner's wireframe: the header band carries the
 * search field, the page is a card grid with a sticky 卡片预览 rail, and
 * every card exposes exactly two entries — 预览 (fills the rail) and
 * 查看详情 (a real navigation to /innovation/mentors/[id]).
 * The directory now comes from `/api/v1/ie/mentors`; filtering runs on
 * the backend and the search input is debounced.
 */

import Link from "next/link";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState, SectionError, SectionSkeleton } from "@/components/ui/sectionStates";
import { useSection } from "@/components/ui/useSection";
import { MentorTags } from "./MentorDetail";
import {
  getPublicMentor,
  getPublicMentors,
  type MentorDetailDto,
  type MentorListDto,
} from "./mentorApi";
import {
  MENTOR_STATES,
  MENTOR_STATE_SHORT,
  MENTOR_TITLES,
  MENTOR_WORK_MODES,
  type MentorGuidanceState,
  type MentorWorkMode,
} from "./mentorLabels";

type Filters = {
  q: string;
  faculty: string;
  title: string;
  states: MentorGuidanceState[];
  modes: MentorWorkMode[];
  weeklyHoursMin: number;
  tags: string[];
};

const EMPTY_FILTERS: Filters = {
  q: "",
  faculty: "",
  title: "",
  states: [],
  modes: [],
  weeklyHoursMin: 0,
  tags: [],
};

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function buildParams(filters: Filters): URLSearchParams {
  const params = new URLSearchParams({ limit: "50" });
  const keyword = filters.q.trim();
  if (keyword) params.set("q", keyword);
  if (filters.faculty) params.set("faculty", filters.faculty);
  if (filters.title) params.set("title", filters.title);
  for (const state of filters.states) params.append("guidance_state", state);
  for (const mode of filters.modes) params.append("work_mode", mode);
  if (filters.weeklyHoursMin) params.set("min_weekly_hours", String(filters.weeklyHoursMin));
  for (const tag of filters.tags) params.append("tag", tag);
  return params;
}

/** Debounce the keyword so typing does not fire one request per keystroke. */
function useDebounced(value: string, ms = 250): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export function MentorsView({
  basePath = "/innovation/mentors",
}: {
  basePath?: string;
}) {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [previewId, setPreviewId] = useState("");
  const keyword = useDebounced(filters.q);
  const params = buildParams({ ...filters, q: keyword });
  const resultsKey = params.toString();
  const facets = useSection(() => getPublicMentors(new URLSearchParams({ limit: "50" })));
  const facetItems = facets.state.status === "ready" ? facets.state.data.items : [];
  const faculties = [...new Set(facetItems.map((mentor) => mentor.faculty))];
  const tags = [...new Set(facetItems.flatMap((mentor) => mentor.tags))];
  const activeCount = [
    filters.faculty !== "",
    filters.title !== "",
    filters.states.length > 0,
    filters.modes.length > 0,
    filters.weeklyHoursMin > 0,
    filters.tags.length > 0,
  ].filter(Boolean).length;
  const patch = (part: Partial<Filters>) => setFilters((current) => ({ ...current, ...part }));

  return (
    <>
      {/* The mint band lives on `.page-head`, so the search must ride
       * inside it — a sibling would sit on the paper and clip the band. */}
      <div className="page-head mentor-head">
        <div className="mentor-head__copy">
          <h1 className="page-title">导师库</h1>
          <p className="page-subtitle">按研究方向与指导方式寻找校内导师</p>
          <p className="field-hint">导师资料由教师本人提交并经管理员认定后公开展示。</p>
        </div>
        <div className="mentor-search">
          <label className="field-label" htmlFor="mentor-q">搜索</label>
          <input
            className="input"
            id="mentor-q"
            type="search"
            placeholder="姓名 / 研究方向 / 指导课题"
            value={filters.q}
            onChange={(event) => patch({ q: event.target.value })}
          />
        </div>
      </div>

      <div className="mentor-browse" data-has-preview={previewId ? "true" : undefined}>
        <section className="section mentor-list" aria-label="导师卡片列表">
          <details className="ie-split__filters">
            <summary>高级筛选{activeCount ? ` · 已设 ${activeCount} 项` : ""}</summary>
            <form
              className="panel form ie-talent-filters"
              aria-label="导师筛选"
              onSubmit={(event) => event.preventDefault()}
            >
              <div className="field">
                <label className="field-label" htmlFor="mentor-faculty">院系</label>
                <select
                  className="input"
                  id="mentor-faculty"
                  value={filters.faculty}
                  onChange={(event) => patch({ faculty: event.target.value })}
                >
                  <option value="">全部院系</option>
                  {faculties.map((faculty) => (
                    <option key={faculty} value={faculty}>{faculty}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="mentor-title">职称</label>
                <select
                  className="input"
                  id="mentor-title"
                  value={filters.title}
                  onChange={(event) => patch({ title: event.target.value })}
                >
                  <option value="">不限职称</option>
                  {MENTOR_TITLES.map((title) => (
                    <option key={title} value={title}>{title}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="mentor-hours">每周可指导</label>
                <select
                  className="input"
                  id="mentor-hours"
                  value={filters.weeklyHoursMin}
                  onChange={(event) => patch({ weeklyHoursMin: Number(event.target.value) })}
                >
                  <option value={0}>不限时长</option>
                  <option value={2}>≥ 2 小时</option>
                  <option value={4}>≥ 4 小时</option>
                  <option value={6}>≥ 6 小时</option>
                  <option value={8}>≥ 8 小时</option>
                </select>
              </div>
              <fieldset className="ie-recruitment-fields">
                <legend className="field-label">指导状态</legend>
                <div className="ie-talent-choices">
                  {(Object.entries(MENTOR_STATES) as [MentorGuidanceState, string][]).map(([value, label]) => (
                    <label className="field-label" key={value}>
                      <input
                        type="checkbox"
                        checked={filters.states.includes(value)}
                        onChange={() => patch({ states: toggle(filters.states, value) })}
                      />{" "}
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="ie-recruitment-fields">
                <legend className="field-label">工作方式</legend>
                <div className="ie-talent-choices">
                  {(Object.entries(MENTOR_WORK_MODES) as [MentorWorkMode, string][]).map(([value, label]) => (
                    <label className="field-label" key={value}>
                      <input
                        type="checkbox"
                        checked={filters.modes.includes(value)}
                        onChange={() => patch({ modes: toggle(filters.modes, value) })}
                      />{" "}
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="ie-recruitment-fields">
                <legend className="field-label">指导领域</legend>
                <p className="field-hint">需同时具备所有所选领域。</p>
                <div className="ie-talent-choices">
                  {tags.map((tag) => (
                    <label className="field-label" key={tag}>
                      <input
                        type="checkbox"
                        checked={filters.tags.includes(tag)}
                        onChange={() => patch({ tags: toggle(filters.tags, tag) })}
                      />{" "}
                      {tag}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="ie-draft-actions">
                <Button type="button" variant="secondary" onClick={() => setFilters(EMPTY_FILTERS)}>
                  清除筛选
                </Button>
              </div>
            </form>
          </details>
          <MentorResults
            key={resultsKey}
            params={params}
            previewId={previewId}
            onPreview={setPreviewId}
            basePath={basePath}
          />
        </section>

        <aside className="mentor-preview" aria-label="卡片预览">
          {previewId ? (
            <MentorPreview
              key={previewId}
              id={previewId}
              basePath={basePath}
              onClose={() => setPreviewId("")}
            />
          ) : (
            <div className="mentor-preview__empty">
              <p className="section-title">卡片预览</p>
              <p className="field-hint">点击卡片上的“预览”，在这里快速查看导师信息。</p>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

function MentorResults({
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
  const { state, retry } = useSection(() => getPublicMentors(params));
  if (state.status === "loading") {
    return (
      <div role="status" aria-label="正在加载导师">
        <SectionSkeleton />
      </div>
    );
  }
  if (state.status === "error") return <SectionError error={state.error} onRetry={retry} />;
  return (
    <>
      <p className="field-hint" role="status">找到 {state.data.total} 位导师</p>
      {state.data.items.length ? (
        <MentorCards
          items={state.data.items}
          previewId={previewId}
          onPreview={onPreview}
          basePath={basePath}
        />
      ) : (
        <EmptyState title="暂无符合条件的导师" hint="可以调整筛选条件后再试。" />
      )}
    </>
  );
}

function MentorCards({
  items,
  previewId,
  onPreview,
  basePath,
}: {
  items: MentorListDto["items"];
  previewId: string;
  onPreview: (id: string) => void;
  basePath: string;
}) {
  return (
    <ul className="mentor-cards">
      {items.map((mentor) => (
        <li className="mentor-card" key={mentor.id}>
          <div className="ie-talent-heading">
            <h2 className="section-title">{mentor.name}</h2>
            <span className="ie-talent-state">{MENTOR_STATE_SHORT[mentor.guidance_state]}</span>
          </div>
          <p className="field-hint">
            {mentor.faculty} · {mentor.title} · 每周 {mentor.weekly_hours} 小时
          </p>
          <MentorTags tags={mentor.tags} />
          <p className="mentor-card__focus">{mentor.research_direction}</p>
          <div className="mentor-card__actions">
            <Button
              variant="ghost"
              aria-pressed={previewId === mentor.id}
              onClick={() => onPreview(mentor.id)}
            >
              预览
            </Button>
            <Button variant="secondary" asChild>
              <Link href={`${basePath}/${mentor.id}`}>查看详情</Link>
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function MentorPreview({
  id,
  basePath,
  onClose,
}: {
  id: string;
  basePath: string;
  onClose: () => void;
}) {
  const { state, retry } = useSection(() => getPublicMentor(id));
  return (
    <div className="mentor-preview__inner">
      <Button variant="ghost" className="mentor-preview__back" onClick={onClose}>
        返回导师列表
      </Button>
      <p className="field-label">卡片预览</p>
      {state.status === "loading" ? (
        <div role="status" aria-label="正在加载导师详情">
          <SectionSkeleton />
        </div>
      ) : state.status === "error" ? (
        <SectionError error={state.error} onRetry={retry} />
      ) : (
        <MentorPreviewBody mentor={state.data} basePath={basePath} />
      )}
    </div>
  );
}

function MentorPreviewBody({
  mentor,
  basePath,
}: {
  mentor: MentorDetailDto;
  basePath: string;
}) {
  return (
    <>
      <div className="ie-talent-heading">
        <h2 className="section-title">{mentor.name}</h2>
        <span className="ie-talent-state">{MENTOR_STATES[mentor.guidance_state]}</span>
      </div>
      <p className="field-hint">{mentor.faculty} · {mentor.title}</p>
      <MentorTags tags={mentor.tags} />
      <dl className="ie-talent-prose">
        <div>
          <dt className="field-label">个人简介</dt>
          <dd>{mentor.introduction}</dd>
        </div>
        <div>
          <dt className="field-label">研究方向</dt>
          <dd>{mentor.research_direction}</dd>
        </div>
        <div>
          <dt className="field-label">可指导课题方向</dt>
          <dd>{mentor.guidance_topics}</dd>
        </div>
        <div>
          <dt className="field-label">每周可指导</dt>
          <dd>{mentor.weekly_hours} 小时 · {MENTOR_WORK_MODES[mentor.work_mode]}</dd>
        </div>
        <div>
          <dt className="field-label">固定答疑时间</dt>
          <dd>{mentor.office_hours || "未填写"}</dd>
        </div>
      </dl>
      <Button asChild>
        <Link href={`${basePath}/${mentor.id}`}>查看完整详情</Link>
      </Button>
    </>
  );
}
