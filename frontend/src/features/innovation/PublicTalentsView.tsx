'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { EmptyState, SectionError, SectionSkeleton } from '@/components/ui/sectionStates';
import { useSection } from '@/components/ui/useSection';
import { useSession } from '@/features/auth/session';
import { getAuthEpoch } from '@/lib/accessToken';
import { describeSectionError, isApiError } from '@/lib/errors';
import { getPublicTalents, getPublicTalent, getTalentTags, downloadPublicTalentFile, saveTalentBlob, type PublicTalentDto, type TalentTagDto } from './talentApi';
import { parseTalentQuery, buildTalentQuery, talentListHref } from './talentQuery';
import { TALENT_STATES } from './talentForm';
import { TalentContacts } from './TalentContacts';
import { talentSize } from './talentPresentation';
import { TalentTags, TalentMaterialFlag, TalentReadingSections, TALENT_MATERIAL_NOTICE } from './TalentOverview';

function useDebounced(value: string, ms = 250): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export function PublicTalentsView({
  id,
  query = '',
  basePath = '/innovation/talents',
}: {
  id?: string;
  query?: string;
  basePath?: string;
}) {
  const { state } = useSession();
  if (state.status !== 'authenticated' || state.me.status !== 'ACTIVE') return null;
  const key = `${state.me.id}:${getAuthEpoch()}`;
  return id ? <TalentDetail key={`${key}:${id}:${query}`} id={id} query={query} /> : <TalentsWorkspace key={key} query={query} basePath={basePath} />;
}

function TalentsWorkspace({ query, basePath }: { query: string; basePath: string }) {
  const router = useRouter();
  const [previewId, setPreviewId] = useState('');
  const [search, setSearch] = useState(() => new URLSearchParams(query).get('q') ?? '');
  const keyword = useDebounced(search);
  const currentQuery = new URLSearchParams(query).get('q') ?? '';
  useEffect(() => {
    const next = keyword.trim();
    if (next === currentQuery) return;
    const params = new URLSearchParams(query);
    if (next) params.set('q', next); else params.delete('q');
    params.delete('offset');
    router.replace(`${basePath}${params.size ? `?${params}` : ''}`);
  }, [basePath, keyword, currentQuery, query, router]);
  return (
    <>
      <div className="page-head mentor-head">
        <div className="mentor-head__copy">
          <h1 className="page-title">人才库</h1>
          <p className="page-subtitle">按能力与合作意向寻找同学</p>
          <p className="field-hint">演示资料为模拟内容；仅展示同学本人确认公开的档案。</p>
        </div>
        <div className="mentor-search">
          <label className="field-label" htmlFor="talent-head-search">搜索</label>
          <input
            className="input"
            id="talent-head-search"
            type="search"
            placeholder="姓名 / 院系 / 技能 / 优势"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>
      <div className="mentor-browse" data-has-preview={previewId ? 'true' : undefined}>
        <section className="section mentor-list" aria-label="人才卡片列表">
          <TalentList key={query} query={query} previewId={previewId} onPreview={setPreviewId} basePath={basePath} />
        </section>
        <aside className="mentor-preview" aria-label="卡片预览">
          {previewId ? (
            <TalentPreview key={previewId} id={previewId} query={query} basePath={basePath} onClose={() => setPreviewId('')} />
          ) : (
            <div className="mentor-preview__empty">
              <p className="section-title">卡片预览</p>
              <p className="field-hint">点击卡片上的“预览”，在这里快速查看同学档案。</p>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

function talentPageHref(filters: ReturnType<typeof parseTalentQuery>, offset: number, basePath: string) {
  const params = buildTalentQuery(filters, offset);
  return `${basePath}${params.size ? `?${params}` : ''}`;
}

function talentDetailHref(filters: ReturnType<typeof parseTalentQuery>, id: string, basePath: string) {
  const params = buildTalentQuery(filters);
  return `${basePath}/${id}${params.size ? `?${params}` : ''}`;
}

function TalentList({ query, previewId, onPreview, basePath }: {
  query: string;
  previewId: string;
  onPreview: (id: string) => void;
  basePath: string;
}) {
  const filters = parseTalentQuery(new URLSearchParams(query));
  const { state, retry } = useSection(async () => {
    const [list, tags] = await Promise.all([getPublicTalents(buildTalentQuery(filters)), getTalentTags()]);
    return { list, tags: tags.items };
  });
  const student = useSession().state;
  const showProfileLink = student.status === 'authenticated' && student.me.role === 'STUDENT';
  return (
    <section className="section ie-talent-directory" aria-label="校内人才库">
      {showProfileLink ? <p><Link className="section-link" href="/profile/talent-profile">建立或管理我的人才档案</Link></p> : null}
      {state.status === 'loading' ? (
        <div role="status" aria-label="正在查找人才"><SectionSkeleton /></div>
      ) : state.status === 'error' ? (
        <SectionError error={state.error} onRetry={retry} />
      ) : (
        <>
          <TalentFilters query={query} tags={state.data.tags} compact basePath={basePath} />
          <p className="field-hint" id="talent-material-notice">{TALENT_MATERIAL_NOTICE} 没有材料也可以公开档案。</p>
          <p className="field-hint" role="status">找到 {state.data.list.total} 位同学，按最近公开时间排序。</p>
          {state.data.list.items.length ? (
            <ul className="mentor-cards">
              {state.data.list.items.map((item) => (
                <li className="mentor-card" key={item.id}>
                  <div className="ie-talent-heading">
                    <h2 className="section-title">{item.name}</h2>
                    <span className="ie-talent-state">{TALENT_STATES[item.cooperation_state]}</span>
                  </div>
                  <p className="field-hint">{item.faculty} · {item.grade}</p>
                  <TalentTags tags={item.tags} />
                  <p className="mentor-card__focus"><strong>我的优势：</strong>{item.advantages}</p>
                  <p className="ie-draft-excerpt field-hint">{item.introduction}</p>
                  <TalentMaterialFlag present={item.has_public_materials} describedBy="talent-material-notice" />
                  <div className="mentor-card__actions">
                    <Button
                      variant="ghost"
                      aria-pressed={previewId === item.id}
                      onClick={() => onPreview(item.id)}
                    >
                      预览
                    </Button>
                    <Button variant="secondary" asChild>
                      <Link href={talentDetailHref(filters, item.id, basePath)}>查看详情</Link>
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="暂无符合条件的人才" hint="只有同学主动公开的档案会出现在这里，可以调整筛选或稍后再来。" />}
          <nav className="ie-draft-actions" aria-label="人才分页">
            {filters.offset > 0 ? <Link href={talentPageHref(filters, Math.max(0, filters.offset - 20), basePath)}>上一页</Link> : null}
            {filters.offset + state.data.list.items.length < state.data.list.total ? <Link href={talentPageHref(filters, filters.offset + 20, basePath)}>下一页</Link> : null}
          </nav>
        </>
      )}
    </section>
  );
}

function TalentFilters({ query, tags, compact = false, basePath }: { query: string; tags: TalentTagDto[]; compact?: boolean; basePath: string }) {
  const router = useRouter();
  const [filters, setFilters] = useState(() => parseTalentQuery(new URLSearchParams(query)));
  function submit(event: FormEvent) {
    event.preventDefault();
    const next = buildTalentQuery(filters, 0);
    router.push(`${basePath}${next.size ? `?${next}` : ''}`);
  }
  const form = <form className="panel form ie-talent-filters" onSubmit={submit} noValidate method="get" aria-label="人才筛选">
    <div className="field"><label className="field-label" htmlFor="talent-filter-state">合作状态筛选</label><select className="input" id="talent-filter-state" value={filters.cooperation_state} onChange={event => setFilters({ ...filters, cooperation_state: event.target.value as typeof filters.cooperation_state })}><option value="">所有合作状态</option>{Object.entries(TALENT_STATES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
    <div className="field"><label className="field-label" htmlFor="talent-filter-materials">作品/证明材料筛选</label><select className="input" id="talent-filter-materials" value={filters.has_public_materials} onChange={event => setFilters({ ...filters, has_public_materials: event.target.value as typeof filters.has_public_materials })}><option value="">全部</option><option value="true">有公开作品或证明材料</option><option value="false">无公开作品或证明材料</option></select></div>
    <fieldset className="ie-recruitment-fields ie-talent-filter-tags"><legend className="field-label">技能筛选</legend><p className="field-hint">最多选择 5 个；需同时具备所有所选标签。</p><div className="ie-talent-choices">{tags.map(tag => <label className="field-label" key={tag.id}><input type="checkbox" checked={filters.tag_ids.includes(tag.id)} disabled={!filters.tag_ids.includes(tag.id) && filters.tag_ids.length >= 5} onChange={event => setFilters({ ...filters, tag_ids: event.target.checked ? [...filters.tag_ids, tag.id] : filters.tag_ids.filter(id => id !== tag.id) })} /> {tag.name}</label>)}</div></fieldset>
    <div className="ie-draft-actions"><Button type="submit">查找人才</Button><Link href={basePath}>清除筛选</Link></div>
  </form>;
  if (!compact) return form;
  return <details className="ie-split__filters"><summary>高级筛选</summary>{form}</details>;
}

function TalentPreview({ id, query, basePath, onClose }: { id: string; query: string; basePath: string; onClose: () => void }) {
  const { state, retry } = useSection(() => getPublicTalent(id));
  return (
    <div className="mentor-preview__inner">
      <Button variant="ghost" className="mentor-preview__back" onClick={onClose}>返回人才列表</Button>
      <p className="field-label">卡片预览</p>
      {state.status === 'loading' ? (
        <div role="status" aria-label="正在加载人才档案"><SectionSkeleton /></div>
      ) : state.status === 'error' ? (
        isApiError(state.error) && state.error.status === 404
          ? <p className="alert alert-error" role="alert">档案不存在或已停止校内展示，请返回列表查看当前人才。</p>
          : <SectionError error={state.error} onRetry={retry} />
      ) : (
        <TalentPreviewBody item={state.data} query={query} basePath={basePath} />
      )}
    </div>
  );
}

function TalentPreviewBody({ item, query, basePath }: { item: PublicTalentDto; query: string; basePath: string }) {
  const content = item.content;
  return (
    <>
      <div className="ie-talent-heading">
        <h2 className="section-title">{content.name}</h2>
        <span className="ie-talent-state">{TALENT_STATES[content.cooperation_state]}</span>
      </div>
      <p className="field-hint">{content.faculty} · {content.grade}</p>
      <TalentTags tags={content.tags} />
      <TalentMaterialFlag present={item.files.length > 0} describedBy="talent-preview-material-notice" />
      <p className="field-hint" id="talent-preview-material-notice">{TALENT_MATERIAL_NOTICE}</p>
      <TalentReadingSections content={content} />
      <Button asChild>
        <Link href={talentDetailHref(parseTalentQuery(new URLSearchParams(query)), item.id, basePath)}>查看完整详情</Link>
      </Button>
    </>
  );
}

function TalentDetail({ id, query, panel = false }: { id: string; query: string; panel?: boolean }) {
  const { state, retry } = useSection(() => getPublicTalent(id));
  const back = <Link className={panel ? 'back-link ie-split__back' : 'back-link'} href={talentListHref(query)}>返回人才列表</Link>;
  const loadingHeading = panel ? <h2 className="ie-split__title">人才档案</h2> : null;
  if (state.status === 'loading') return <>{panel ? back : null}{loadingHeading}<SectionSkeleton /></>;
  if (state.status === 'error') return <>{panel ? back : null}{loadingHeading}{isApiError(state.error) && state.error.status === 404 ? <p className="alert alert-error" role="alert">档案不存在或已停止校内展示，请返回列表查看当前人才。</p> : <SectionError error={state.error} onRetry={retry} />}</>;
  const item = state.data;
  const content = item.content;
  const title = panel ? <h2 className="ie-split__title">{content.name}</h2> : <h2 className="page-title">{content.name}</h2>;
  return <article className="section ie-talent-public mentor-detail" aria-label="校内人才详情">
    {panel ? <nav className="ie-split__crumbs" aria-label="当前位置"><Link href="/innovation">创新创业</Link><span aria-hidden="true">/</span><Link href={talentListHref(query)}>人才库</Link><span aria-hidden="true">/</span><span aria-current="page">{content.name}</span></nav> : null}
    {panel ? back : null}
    <header className="ie-talent-summary">
      <div className="ie-talent-heading">{title}<span className="ie-talent-state">{TALENT_STATES[content.cooperation_state]}</span></div>
      <p className="page-subtitle">{content.faculty} · {content.grade}</p>
      <TalentTags tags={content.tags} />
      <TalentMaterialFlag present={item.files.length > 0} describedBy="talent-detail-material-notice" />
      <p className="field-hint">同学本人填写并确认公开，未经成果核实。</p>
      <p className="field-hint" id="talent-detail-material-notice">{TALENT_MATERIAL_NOTICE}</p>
    </header>
    <TalentReadingSections content={content} />
    <section className="section" aria-label="公开作品链接"><h2 className="section-title">作品链接</h2>{content.links.length ? <ul>{content.links.map((link, index) => <li key={index}><a href={link.url} target="_blank" rel="noopener noreferrer">{link.title}（新窗口）</a></li>)}</ul> : <p className="field-hint">暂无作品链接。</p>}</section>
    <TalentPublicFiles key={`files:${item.public_version}`} item={item} onRefresh={retry} />
    <TalentContacts key={`contacts:${item.public_version}`} item={item} onRefresh={retry} />
  </article>;
}

function TalentPublicFiles({ item, onRefresh }: { item: PublicTalentDto; onRefresh: () => void }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [changed, setChanged] = useState(false); const active = useRef(false); const epoch = useRef(getAuthEpoch()); const running = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  async function download(file: PublicTalentDto['files'][number]) { if (running.current) return; running.current = true; setBusy(true); setError(''); try { const blob = await downloadPublicTalentFile(item.id, file.id, item.public_version); if (active.current && epoch.current === getAuthEpoch()) saveTalentBlob(blob, file.name); } catch (cause) { if (active.current && epoch.current === getAuthEpoch()) { setError(isApiError(cause) && cause.status === 404 ? '档案或文件已停止公开，无法下载。' : describeSectionError(cause).message); setChanged(isApiError(cause) && [404, 409].includes(cause.status)); } } finally { running.current = false; if (active.current && epoch.current === getAuthEpoch()) setBusy(false); } }
  return <section className="section" aria-label="公开作品文件"><h2 className="section-title">作品与证明文件</h2>{item.files.length ? <ul className="ie-draft-list">{item.files.map(file => <li className="ie-draft-row" key={file.id}><div className="ie-draft-copy"><p>{file.name} · {talentSize(file.size)}</p><Button variant="secondary" disabled={busy || changed} onClick={() => void download(file)}>下载 {file.name}</Button></div></li>)}</ul> : <p className="field-hint">暂无公开文件。</p>}<p className="field-hint" role="status">{busy ? '正在核对权限并读取文件…' : ''}</p>{error ? <p className="alert alert-error" role="alert">{error}</p> : null}{changed ? <Button variant="secondary" onClick={onRefresh}>刷新档案</Button> : null}</section>;
}
