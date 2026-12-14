import type { MentorDetailDto } from "./mentorApi";
import { MENTOR_STATES, MENTOR_WORK_MODES } from "./mentorLabels";

export function MentorTags({ tags }: { tags: string[] }) {
  return (
    <ul className="ie-talent-tags" aria-label="指导领域">
      {tags.map((tag) => (
        <li key={tag}>{tag}</li>
      ))}
    </ul>
  );
}

/** Full mentor detail — the standalone page behind each card's 查看详情. */
export function MentorDetail({ mentor }: { mentor: MentorDetailDto }) {
  return (
    <article className="section ie-talent-public mentor-detail" aria-label="校内导师详情">
      <header className="ie-talent-summary">
        <div className="ie-talent-heading">
          <h2 className="page-title">{mentor.name}</h2>
          <span className="ie-talent-state">{MENTOR_STATES[mentor.guidance_state]}</span>
        </div>
        <p className="page-subtitle">{mentor.faculty} · {mentor.title}</p>
        <MentorTags tags={mentor.tags} />
        <p className="field-hint">导师资料由教师本人提交并经管理员认定后公开展示。</p>
      </header>
      <section className="ie-talent-reading" aria-label="简介与研究方向">
        <h2 className="section-title">简介与研究方向</h2>
        <dl className="ie-talent-prose">
          <div>
            <dt className="field-label">个人简介</dt>
            <dd>{mentor.introduction}</dd>
          </div>
          <div>
            <dt className="field-label">研究方向</dt>
            <dd>{mentor.research_direction}</dd>
          </div>
        </dl>
      </section>
      <section className="ie-talent-reading" aria-label="指导方向">
        <h2 className="section-title">指导方向</h2>
        <dl className="ie-talent-prose">
          <div>
            <dt className="field-label">可指导课题方向</dt>
            <dd>{mentor.guidance_topics}</dd>
          </div>
          <div>
            <dt className="field-label">指导方式与要求</dt>
            <dd>{mentor.mentoring_notes || "未填写"}</dd>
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
      </section>
      <section className="ie-talent-reading" aria-label="代表性成果">
        <h2 className="section-title">代表性成果</h2>
        {mentor.achievements ? (
          <p>{mentor.achievements}</p>
        ) : (
          <p className="field-hint">暂未填写。</p>
        )}
      </section>
      <section className="section" aria-label="联系导师">
        <h2 className="section-title">联系这位老师</h2>
        <p className="field-hint">公开页面不展示联系方式；如需联系，请通过学院渠道。</p>
      </section>
    </article>
  );
}
