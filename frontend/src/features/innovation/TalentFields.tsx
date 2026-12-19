'use client';
import { Button } from '@/components/ui/button';
import { AuthField } from '@/components/forms/AuthField';
import { codePointCount } from './formUtils';
import type { TalentTagDto, TalentContactChannel } from './talentApi';
import { TALENT_TEXT_FIELDS, TALENT_STATES, TALENT_WORK_MODES, type TalentForm, type TalentFormErrors } from './talentForm';
import { CONTACT_LABELS, RECRUITMENT_CONTACT_INPUTS } from './contactFields';
import type { ReactNode } from 'react';

/** Section anchors shared by the editor's section nav and the fieldsets. */
export const TALENT_FORM_SECTIONS = [
  { id: 'talent-section-basic', label: '基本信息' },
  { id: 'talent-section-profile', label: '个人与优势' },
  { id: 'talent-section-cooperation', label: '合作意向' },
  { id: 'talent-section-experience', label: '实践经历' },
  { id: 'talent-section-portfolio', label: '标签与作品' },
  { id: 'talent-section-contact', label: '联系授权' },
] as const;

function fieldHint(key: string, required: boolean, limit: number): string {
  const extra =
    key === 'name'
      ? '填写你愿意在校内展示的姓名。'
      : key === 'advantages'
        ? '可写愿意学习、沟通协作或已有小技能，无需获奖经历。'
        : '';
  return `${required ? '公开时必填' : '选填'}，最多 ${limit} 字。${extra}`;
}

export function TalentFields({ form, tags, errors, onChange, files }: { form: TalentForm; tags: TalentTagDto[]; errors: TalentFormErrors; onChange: (form: TalentForm) => void; files?: ReactNode }) {
  const textFields = (keys: ReadonlyArray<string>) =>
    TALENT_TEXT_FIELDS.filter((field) => keys.includes(field.key)).map(({ key, label, limit, rows, required }) => (
      <div className="field" key={key}>
        <div className="field-head">
          <label className="field-label" htmlFor={`talent-${key}`}>{label}</label>
          <span className="field-counter" data-over={codePointCount(form[key].trim()) > limit ? 'true' : undefined}>
            {codePointCount(form[key].trim())}/{limit}
          </span>
        </div>
        <textarea
          className="input ie-draft-textarea"
          id={`talent-${key}`}
          name={`talent-${key}`}
          rows={rows}
          value={form[key]}
          aria-invalid={errors[key] ? true : undefined}
          aria-describedby={`talent-${key}-hint${errors[key] ? ` talent-${key}-error` : ''}`}
          onChange={(event) => onChange({ ...form, [key]: event.target.value })}
        />
        <p className="field-hint" id={`talent-${key}-hint`}>{fieldHint(key, required, limit)}</p>
        {errors[key] ? <p className="field-error" id={`talent-${key}-error`}>{errors[key]}</p> : null}
      </div>
    ));

  return (
    <>
      <section className="ie-talent-section" id="talent-section-basic" aria-labelledby="talent-section-basic-title">
        <h3 className="section-title ie-talent-section-title" id="talent-section-basic-title">基本信息</h3>
        <p className="field-hint">公开时必填，显示在公开档案头部。</p>
        <div className="ie-talent-identity-fields">{textFields(['name', 'faculty', 'grade'])}</div>
      </section>

      <section className="ie-talent-section" id="talent-section-profile" aria-labelledby="talent-section-profile-title">
        <h3 className="section-title ie-talent-section-title" id="talent-section-profile-title">个人与优势</h3>
        <p className="field-hint">公开时必填；用具体的小事说明你愿意做什么、擅长什么。</p>
        {textFields(['introduction', 'advantages'])}
      </section>

      <section className="ie-talent-section" id="talent-section-cooperation" aria-labelledby="talent-section-cooperation-title">
        <h3 className="section-title ie-talent-section-title" id="talent-section-cooperation-title">合作意向</h3>
        <p className="field-hint">公开时需选择当前合作状态；方向、角色和时间投入均可留空。</p>
        <div className="field">
          <label className="field-label" htmlFor="talent-cooperation_state">当前合作状态</label>
          <select
            className="input"
            id="talent-cooperation_state"
            name="talent-cooperation_state"
            value={form.cooperation_state}
            aria-invalid={!!errors.cooperation_state}
            aria-describedby="talent-state-hint talent-state-error"
            onChange={(event) => onChange({ ...form, cooperation_state: event.target.value as TalentForm['cooperation_state'] })}
          >
            <option value="">请选择</option>
            {Object.entries(TALENT_STATES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
          <p className="field-hint" id="talent-state-hint">公开时必填。“暂不接洽”仍保留校内展示；停止展示请使用“关闭校内展示”。</p>
          <p className="field-error" id="talent-state-error">{errors.cooperation_state}</p>
        </div>
        {textFields(['cooperation_direction', 'desired_roles'])}
        <div className="ie-talent-cooperation-fields">
          <AuthField
            name="talent-weekly_hours"
            label="每周可投入小时"
            hint="0～168 的整数；留空表示未填写。"
            error={errors.weekly_hours}
            inputProps={{ inputMode: 'numeric', value: form.weekly_hours, onChange: (event) => onChange({ ...form, weekly_hours: event.target.value }) }}
          />
          <div className="field">
            <label className="field-label" htmlFor="talent-work_mode">合作方式</label>
            <select
              className="input"
              id="talent-work_mode"
              value={form.work_mode}
              onChange={(event) => onChange({ ...form, work_mode: event.target.value as TalentForm['work_mode'] })}
            >
              {Object.entries(TALENT_WORK_MODES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
          </div>
        </div>
      </section>

      <section className="ie-talent-section" id="talent-section-experience" aria-labelledby="talent-section-experience-title">
        <h3 className="section-title ie-talent-section-title" id="talent-section-experience-title">实践经历</h3>
        <p className="field-hint">选填；没有经历也可以建档和公开，从愿意尝试的小任务开始。</p>
        {textFields(['experience'])}
      </section>

      <section className="ie-talent-section" id="talent-section-portfolio" aria-labelledby="talent-section-portfolio-title">
        <h3 className="section-title ie-talent-section-title" id="talent-section-portfolio-title">标签与作品</h3>
        <p className="field-hint">公开时至少选择 1 个技能标签，最多 10 个；技能补充、作品链接与文件均可留空。</p>
        <fieldset
          className="ie-recruitment-fields"
          name="talent-tag_ids"
          tabIndex={-1}
          aria-invalid={!!errors.tag_ids}
          aria-describedby="talent-tags-hint talent-tags-error"
        >
          <legend className="ie-talent-subsection-title">技能标签</legend>
          <p className="field-hint" id="talent-tags-hint">请选择你实际具备或能参与的能力。</p>
          <div className="ie-talent-choices">
            {tags.map((tag) => (
              <label className="field-label" key={tag.id}>
                <input
                  type="checkbox"
                  checked={form.tag_ids.includes(tag.id)}
                  disabled={!form.tag_ids.includes(tag.id) && form.tag_ids.length >= 10}
                  onChange={(event) => onChange({ ...form, tag_ids: event.target.checked ? [...form.tag_ids, tag.id] : form.tag_ids.filter((id) => id !== tag.id) })}
                />{' '}
                {tag.name}
              </label>
            ))}
          </div>
          {form.tag_ids.some((id) => !tags.some((tag) => tag.id === id)) ? (
            <>
              <p className="field-error">部分已选标签已停用，请移除后重新选择。</p>
              <Button variant="secondary" onClick={() => onChange({ ...form, tag_ids: form.tag_ids.filter((id) => tags.some((tag) => tag.id === id)) })}>
                移除停用标签
              </Button>
            </>
          ) : null}
          <p className="field-error" id="talent-tags-error">{errors.tag_ids}</p>
        </fieldset>

        {textFields(['skill_notes'])}

        <fieldset className="ie-recruitment-fields" name="talent-links" tabIndex={-1}>
          <legend className="ie-talent-subsection-title">作品链接（选填）</legend>
          <p className="field-hint">最多 5 个完整的 http/https 链接，公开预览时再次核对。</p>
          {form.links.map((link, index) => (
            <div className="field" key={index}>
              <AuthField
                name={`talent-link-title-${index}`}
                label={`作品 ${index + 1} 名称`}
                error={errors[`link-title-${index}`]}
                inputProps={{
                  value: link.title,
                  onChange: (event) => onChange({ ...form, links: form.links.map((item, i) => i === index ? { ...item, title: event.target.value } : item) }),
                }}
              />
              <AuthField
                name={`talent-link-url-${index}`}
                label={`作品 ${index + 1} 链接`}
                error={errors[`link-url-${index}`]}
                inputProps={{
                  type: 'url',
                  value: link.url,
                  onChange: (event) => onChange({ ...form, links: form.links.map((item, i) => i === index ? { ...item, url: event.target.value } : item) }),
                }}
              />
              <Button variant="ghost" onClick={() => onChange({ ...form, links: form.links.filter((_, i) => i !== index) })}>
                移除作品链接 {index + 1}
              </Button>
            </div>
          ))}
          <Button variant="secondary" disabled={form.links.length >= 5} onClick={() => onChange({ ...form, links: [...form.links, { title: '', url: '' }] })}>
            添加作品链接
          </Button>
          {errors.links ? <p className="field-error" role="alert">{errors.links}</p> : null}
        </fieldset>

        {files}
      </section>

      <section className="ie-talent-section" id="talent-section-contact" aria-labelledby="talent-section-contact-title">
        <h3 className="section-title ie-talent-section-title" id="talent-section-contact-title">联系授权</h3>
        <p className="field-hint">选填；不勾选也可以公开。仅提供你主动填写的渠道，不使用账号绑定资料。</p>
        <details className="ie-talent-disclosure">
          <summary>说明</summary>
          <p className="field-hint">校内查看者点击后才会读取联系值，读取会留存审计记录。取消勾选只改变草稿；要立即停止当前公开渠道的读取，请使用“立即撤回”。</p>
        </details>
        {(Object.keys(CONTACT_LABELS) as TalentContactChannel[]).map((channel) => {
          const contact = form.contacts.find((item) => item.channel === channel);
          return (
            <div className="field" key={channel}>
              <label className="field-label">
                <input
                  type="checkbox"
                  checked={!!contact}
                  onChange={(event) => onChange({ ...form, contacts: event.target.checked ? [...form.contacts, { channel, value: '' }] : form.contacts.filter((item) => item.channel !== channel) })}
                />{' '}
                授权{CONTACT_LABELS[channel]}
              </label>
              {contact ? (
                <AuthField
                  name={`talent-contact-${channel}`}
                  label={CONTACT_LABELS[channel]}
                  hint={RECRUITMENT_CONTACT_INPUTS[channel].hint}
                  error={errors[`contact-${channel}`]}
                  inputProps={{
                    type: RECRUITMENT_CONTACT_INPUTS[channel].type,
                    inputMode: RECRUITMENT_CONTACT_INPUTS[channel].inputMode,
                    autoComplete: 'off',
                    value: contact.value,
                    onChange: (event) => onChange({ ...form, contacts: form.contacts.map((item) => item.channel === channel ? { ...item, value: event.target.value } : item) }),
                  }}
                />
              ) : null}
            </div>
          );
        })}
      </section>
    </>
  );
}