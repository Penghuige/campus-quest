"use client";

/**
 * 我的导师档案（教师端）：保存草稿、提交认定、查看审核结果。
 *
 * The teacher-owned draft is private until an ADMIN certifies it; saving
 * never publishes anything. Submission freezes the saved version, and a
 * rejection returns the reason so the teacher can revise and resubmit.
 */

import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { SectionError, SectionSkeleton } from "@/components/ui/sectionStates";
import { useSection } from "@/components/ui/useSection";
import { describeSectionError, isApiError } from "@/lib/errors";
import { formatDeadlineDateTime, parseServerInstant } from "@/lib/time";

import { MENTOR_STATES, MENTOR_TITLES, MENTOR_WORK_MODES } from "./mentorLabels";
import {
  getMentorProfile,
  saveMentorProfile,
  submitMentorApplication,
  type MentorApplicationStateDto,
  type MentorProfileFieldsDto,
  type MentorProfileStateDto,
} from "./mentorVerificationApi";

const EMPTY_FIELDS: MentorProfileFieldsDto = {
  name: "",
  faculty: "",
  title: "讲师",
  research_direction: "",
  introduction: "",
  guidance_topics: "",
  mentoring_notes: "",
  achievements: "",
  office_hours: "",
  weekly_hours: 2,
  work_mode: "EITHER",
  guidance_state: "OPEN_FOR_MENTORING",
  tags: [],
  has_public_materials: true,
};

const TEXT_FIELDS = [
  { key: "introduction", label: "个人简介", rows: 4, max: 2000, hint: "公开后学生可见，请勿填写手机号或邮箱。" },
  { key: "research_direction", label: "研究方向", rows: 2, max: 200, hint: "用一句话说明主要研究方向，200 字以内。" },
  { key: "guidance_topics", label: "可指导课题方向", rows: 4, max: 2000, hint: "学生据此判断是否适合申请指导。" },
  { key: "mentoring_notes", label: "指导方式与要求", rows: 3, max: 2000, hint: "例如组会频率、过程记录要求。" },
  { key: "achievements", label: "代表性成果", rows: 3, max: 2000, hint: "可填写公开项目、论文或获奖情况。" },
] as const;

function parseTags(text: string): string[] {
  const seen = new Set<string>();
  for (const raw of text.split(/[,，、]/)) {
    const tag = raw.trim();
    if (tag && !seen.has(tag)) seen.add(tag);
  }
  return [...seen].slice(0, 10);
}

const REQUIRED_TEXT = [
  { key: "name", label: "姓名" },
  { key: "faculty", label: "院系" },
  { key: "research_direction", label: "研究方向" },
  { key: "office_hours", label: "固定答疑时间" },
] as const;

const FIELD_LABELS: Record<string, string> = {
  name: "姓名",
  faculty: "院系",
  title: "职称",
  research_direction: "研究方向",
  introduction: "个人简介",
  guidance_topics: "可指导课题方向",
  mentoring_notes: "指导方式与要求",
  achievements: "代表性成果",
  office_hours: "固定答疑时间",
  weekly_hours: "每周可指导小时数",
  work_mode: "工作方式",
  guidance_state: "指导状态",
  tags: "指导领域",
  has_public_materials: "公开材料",
  version: "档案版本",
};

/** Same bounds the backend enforces, checked before the request so the
 * page can say which field needs attention instead of a generic 422. */
function validate(fields: MentorProfileFieldsDto, tags: string[]): string | null {
  for (const field of REQUIRED_TEXT) {
    if (!fields[field.key].trim()) return `请填写「${field.label}」后再保存。`;
  }
  if (tags.some((tag) => tag.length > 20)) {
    return "「指导领域」的单个标签不能超过 20 个字，请拆分或缩短后重试。";
  }
  if (
    !Number.isInteger(fields.weekly_hours) ||
    fields.weekly_hours < 0 ||
    fields.weekly_hours > 40
  ) {
    return "「每周可指导小时数」需为 0–40 的整数。";
  }
  return null;
}

function backendFieldMessage(details: unknown): string | null {
  if (typeof details !== "object" || details === null) return null;
  const labels = [
    ...new Set(
      Object.keys(details as Record<string, unknown>).map(
        (key) => FIELD_LABELS[key.split(".")[0]] ?? key,
      ),
    ),
  ];
  return labels.length ? `请检查：${labels.join("、")}` : null;
}

function statusView(application: MentorApplicationStateDto) {
  if (application.status === "PENDING") {
    return {
      label: "等待管理员认定",
      hint: "已提交第 " + (application.profile_version ?? 1) + " 版档案。审核通过后会自动出现在导师库。",
    };
  }
  if (application.status === "APPROVED") {
    return {
      label: "已通过认定",
      hint: "公开信息已更新为本次通过的档案。修改并重新提交后，需再次审核。",
    };
  }
  if (application.status === "REJECTED") {
    return {
      label: "认定未通过",
      hint: application.review_comment
        ? `驳回原因：${application.review_comment}`
        : "管理员未通过本次认定，请修改后重新提交。",
    };
  }
  return {
    label: "尚未提交认定",
    hint: "填写并保存档案后提交认定，管理员审核通过后公开展示。",
  };
}

export function MentorProfileEditor() {
  const { state, retry } = useSection(getMentorProfile);
  return (
    <section className="section" aria-label="我的导师档案">
      <h2 className="section-title">我的导师档案</h2>
      {state.status === "loading" ? (
        <div role="status" aria-label="正在读取导师档案">
          <SectionSkeleton lines={6} />
        </div>
      ) : state.status === "error" ? (
        <SectionError error={state.error} onRetry={retry} />
      ) : (
        <ProfileForm initial={state.data} />
      )}
    </section>
  );
}

function ProfileForm({ initial }: { initial: MentorProfileStateDto }) {
  const [record, setRecord] = useState(initial);
  const [form, setForm] = useState<MentorProfileFieldsDto>(initial.profile ?? EMPTY_FIELDS);
  const [tagsText, setTagsText] = useState((initial.profile?.tags ?? []).join("、"));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; requestId: string | null } | null>(null);
  const [message, setMessage] = useState("");
  const savedRef = useRef<HTMLButtonElement>(null);

  const view = statusView(record.application);
  const pending = record.application.status === "PENDING";
  const canSubmit =
    !pending && (record.application.status !== "APPROVED" || dirty);
  const busyLabel = busy ? "正在保存…" : "";

  function change<K extends keyof MentorProfileFieldsDto>(
    key: K,
    value: MentorProfileFieldsDto[K],
  ) {
    setForm((current) => ({ ...current, [key]: value }));
    setDirty(true);
    setMessage("");
  }

  async function persist(submit: boolean) {
    if (busy || (submit && !canSubmit)) return;
    const tags = parseTags(tagsText);
    const invalid = validate(form, tags);
    if (invalid) {
      setError({ message: invalid, requestId: null });
      setMessage("");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage("");
    try {
      let next = await saveMentorProfile({
        ...form,
        tags,
        version: record.version,
      });
      if (submit) {
        await submitMentorApplication(next.version);
        next = await getMentorProfile();
      }
      setRecord(next);
      setForm(next.profile ?? EMPTY_FIELDS);
      setTagsText((next.profile?.tags ?? []).join("、"));
      setDirty(false);
      setMessage(submit ? "导师档案已保存并提交认定，等待管理员审核。" : "导师档案已保存。");
    } catch (cause) {
      if (isApiError(cause) && cause.code === "CONFLICT") {
        setError({
          message: "档案或认定状态已改变，请重新读取后再操作。",
          requestId: cause.requestId,
        });
      } else if (isApiError(cause) && cause.code === "VALIDATION_ERROR") {
        setError({
          message: backendFieldMessage(cause.details) ?? "请检查档案内容后重试。",
          requestId: cause.requestId,
        });
      } else {
        const view = describeSectionError(cause);
        setError({ message: view.message, requestId: view.requestId });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel form ie-draft-form">
      <p role="status" aria-label="导师认定状态">{view.label}</p>
      <p className="field-hint">{view.hint}</p>
      {record.application.requested_at ? (
        <p className="field-hint">
          提交时间：
          <time dateTime={record.application.requested_at}>
            {formatDeadlineDateTime(parseServerInstant(record.application.requested_at))}
          </time>
        </p>
      ) : null}
      {record.application.reviewed_at ? (
        <p className="field-hint">
          审核时间：
          <time dateTime={record.application.reviewed_at}>
            {formatDeadlineDateTime(parseServerInstant(record.application.reviewed_at))}
          </time>
        </p>
      ) : null}
      {pending ? (
        <p className="alert alert-warning" role="status">
          审核期间仍可保存档案；新的修改需等本次审核结束后再提交。
        </p>
      ) : null}

      <div className="field">
        <label className="field-label" htmlFor="mentor-name">姓名</label>
        <input
          className="input"
          id="mentor-name"
          maxLength={50}
          required
          value={form.name}
          disabled={busy}
          onChange={(event) => change("name", event.target.value)}
        />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="mentor-faculty">院系</label>
        <input
          className="input"
          id="mentor-faculty"
          maxLength={100}
          required
          value={form.faculty}
          disabled={busy}
          onChange={(event) => change("faculty", event.target.value)}
        />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="mentor-title">职称</label>
        <select
          className="input"
          id="mentor-title"
          value={form.title}
          disabled={busy}
          onChange={(event) => change("title", event.target.value)}
        >
          {MENTOR_TITLES.map((title) => (
            <option key={title} value={title}>{title}</option>
          ))}
        </select>
      </div>

      {TEXT_FIELDS.map((field) => (
        <div className="field" key={field.key}>
          <label className="field-label" htmlFor={`mentor-${field.key}`}>{field.label}</label>
          <textarea
            className="input ie-draft-textarea"
            id={`mentor-${field.key}`}
            rows={field.rows}
            maxLength={field.max}
            required={field.key !== "mentoring_notes" && field.key !== "achievements"}
            value={form[field.key]}
            disabled={busy}
            aria-describedby={`mentor-${field.key}-hint`}
            onChange={(event) => change(field.key, event.target.value)}
          />
          <p className="field-hint" id={`mentor-${field.key}-hint`}>{field.hint}</p>
        </div>
      ))}

      <div className="field">
        <label className="field-label" htmlFor="mentor-office-hours">固定答疑时间</label>
        <input
          className="input"
          id="mentor-office-hours"
          maxLength={100}
          required
          placeholder="例如：周三 14:00-16:00"
          value={form.office_hours}
          disabled={busy}
          onChange={(event) => change("office_hours", event.target.value)}
        />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="mentor-weekly-hours">每周可指导小时数</label>
        <input
          className="input"
          id="mentor-weekly-hours"
          type="number"
          min={0}
          max={40}
          value={form.weekly_hours}
          disabled={busy}
          onChange={(event) => change("weekly_hours", Number(event.target.value))}
        />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="mentor-work-mode">工作方式</label>
        <select
          className="input"
          id="mentor-work-mode"
          value={form.work_mode}
          disabled={busy}
          onChange={(event) => change("work_mode", event.target.value as MentorProfileFieldsDto["work_mode"])}
        >
          {(Object.entries(MENTOR_WORK_MODES) as [MentorProfileFieldsDto["work_mode"], string][]).map(
            ([value, label]) => <option key={value} value={value}>{label}</option>,
          )}
        </select>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="mentor-guidance-state">指导状态</label>
        <select
          className="input"
          id="mentor-guidance-state"
          value={form.guidance_state}
          disabled={busy}
          onChange={(event) => change("guidance_state", event.target.value as MentorProfileFieldsDto["guidance_state"])}
        >
          {(Object.entries(MENTOR_STATES) as [MentorProfileFieldsDto["guidance_state"], string][]).map(
            ([value, label]) => <option key={value} value={value}>{label}</option>,
          )}
        </select>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="mentor-tags">指导领域</label>
        <input
          className="input"
          id="mentor-tags"
          placeholder="用顿号或逗号分隔，最多 10 个"
          value={tagsText}
          disabled={busy}
          aria-describedby="mentor-tags-hint"
          onChange={(event) => {
            setTagsText(event.target.value);
            setDirty(true);
            setMessage("");
          }}
        />
        <p className="field-hint" id="mentor-tags-hint">例如：人工智能、数据分析、创新创业；单个标签不超过 20 个字。</p>
      </div>
      <label className="field-label">
        <input
          type="checkbox"
          checked={form.has_public_materials}
          disabled={busy}
          onChange={(event) => change("has_public_materials", event.target.checked)}
        />{" "}
        我有可公开展示的材料
      </label>

      {error ? (
        <div className="alert alert-error" role="alert">
          <p>{error.message}</p>
          {error.requestId ? <p className="req-id">请求 ID：{error.requestId}</p> : null}
        </div>
      ) : null}
      {message ? (
        <p role="status" aria-label="导师档案操作结果" className="alert alert-success">
          {message}
        </p>
      ) : null}

      <div className="ie-draft-actions">
        <Button
          ref={savedRef}
          disabled={busy}
          aria-busy={busy}
          onClick={() => void persist(false)}
        >
          {busy ? <span className="spinner" aria-hidden="true" /> : null}
          {busyLabel || "保存档案"}
        </Button>
        <Button
          variant="secondary"
          disabled={busy || !canSubmit}
          onClick={() => void persist(true)}
        >
          保存并提交认定
        </Button>
      </div>
      <p className="field-hint">
        {pending
          ? "本次申请仍在审核中；审核结束后可提交新的修改。"
          : record.application.status === "APPROVED" && !dirty
            ? "当前档案已通过认定；修改后需要重新提交审核。"
            : "提交后会冻结当前已保存的档案，管理员审核通过后公开展示。"}
      </p>
    </div>
  );
}
