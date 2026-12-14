"use client";

/**
 * 导师认定（管理员）：查看教师提交的档案快照，通过或驳回。
 *
 * The queue exposes only directory-facing facts (name/faculty/title).
 * Opening one application reads the frozen snapshot; every decision is
 * version-checked and audited by the backend. Rejection requires a
 * concrete reason so the teacher can revise and resubmit.
 */

import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState, SectionError, SectionSkeleton } from "@/components/ui/sectionStates";
import { useSection } from "@/components/ui/useSection";
import { useSession } from "@/features/auth/session";
import { getAuthEpoch } from "@/lib/accessToken";
import { describeSectionError, isApiError } from "@/lib/errors";
import { formatDeadlineDateTime, parseServerInstant } from "@/lib/time";

import { MENTOR_STATES, MENTOR_WORK_MODES } from "./mentorLabels";
import {
  approveMentorApplication,
  getMentorApplication,
  listMentorApplications,
  rejectMentorApplication,
  type MentorApplicationDetailDto,
  type MentorApplicationStateDto,
} from "./mentorVerificationApi";

const PAGE_LIMIT = 20;

export function MentorApplicationAdmin() {
  const { state } = useSession();
  if (state.status !== "authenticated" || state.me.role !== "ADMIN" || state.me.status !== "ACTIVE") {
    return null;
  }
  return <Directory key={`${state.me.id}:${getAuthEpoch()}`} />;
}

function Directory() {
  const [offset, setOffset] = useState(0);
  return <DirectoryPage key={offset} offset={offset} onPage={setOffset} />;
}

function DirectoryPage({ offset, onPage }: { offset: number; onPage: (offset: number) => void }) {
  const { state, retry } = useSection(() => listMentorApplications({ limit: PAGE_LIMIT, offset }));
  const [selected, setSelected] = useState("");
  const [completed, setCompleted] = useState<string[]>([]);
  if (state.status === "loading") {
    return <div role="status" aria-label="正在读取导师认定队列"><SectionSkeleton lines={6} /></div>;
  }
  if (state.status === "error") return <SectionError error={state.error} onRetry={retry} />;
  const markDone = (userId: string) => {
    setCompleted((previous) => (previous.includes(userId) ? previous : [...previous, userId]));
    retry();
  };
  return (
    <section className="section" aria-label="导师认定申请队列">
      <div className="section-head">
        <h2 className="section-title">等待认定的导师申请</h2>
        <Button variant="ghost" onClick={retry}>刷新申请队列</Button>
      </div>
      <p className="field-hint">
        列表只展示公开档案中的姓名、院系与职称。打开申请后可查看完整快照；通过后自动进入导师库。
      </p>
      {state.data.items.length === 0 ? (
        <EmptyState title="暂无等待认定的导师申请" hint="教师保存档案并提交认定后，会出现在这里。" />
      ) : (
        <div className="table-scroll">
          <table className="staff-table" aria-label="导师认定申请列表">
            <thead>
              <tr>
                <th scope="col">姓名</th>
                <th scope="col">院系</th>
                <th scope="col">职称</th>
                <th scope="col">提交时间</th>
                <th scope="col">状态</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              {state.data.items.map((application) => (
                <tr key={application.application_id}>
                  <td className="staff-cell-title">{application.name}</td>
                  <td>{application.faculty}</td>
                  <td>{application.title}</td>
                  <td>
                    <time dateTime={application.requested_at}>
                      {formatDeadlineDateTime(parseServerInstant(application.requested_at))}
                    </time>
                  </td>
                  <td>{completed.includes(application.user_id) ? "已处理" : "等待认定"}</td>
                  <td>
                    <Button
                      variant="secondary"
                      disabled={completed.includes(application.user_id)}
                      onClick={() => setSelected(application.user_id)}
                    >
                      查看申请
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {state.data.items.length > 0 || offset > 0 ? (
        <nav className="ie-draft-actions" aria-label="导师认定分页">
          <Button variant="secondary" disabled={offset === 0} onClick={() => onPage(Math.max(0, offset - PAGE_LIMIT))}>
            上一页申请
          </Button>
          <span>第 {offset / PAGE_LIMIT + 1} 页，共 {state.data.total} 条申请</span>
          <Button
            variant="secondary"
            disabled={offset + PAGE_LIMIT >= state.data.total}
            onClick={() => onPage(offset + PAGE_LIMIT)}
          >
            下一页申请
          </Button>
        </nav>
      ) : null}
      {selected && state.data.items.some((item) => item.user_id === selected) ? (
        <ApplicationLoader key={selected} userId={selected} onDecided={() => markDone(selected)} />
      ) : null}
    </section>
  );
}

function ApplicationLoader({ userId, onDecided }: { userId: string; onDecided: () => void }) {
  const { state, retry } = useSection(() => getMentorApplication(userId));
  if (state.status === "loading") {
    return <div role="status" aria-label="正在读取导师认定详情"><SectionSkeleton /></div>;
  }
  if (state.status === "error") return <SectionError error={state.error} onRetry={retry} />;
  return <ApplicationDetail initial={state.data} onDecided={onDecided} />;
}

const DETAIL_ROWS = [
  ["research_direction", "研究方向"],
  ["introduction", "个人简介"],
  ["guidance_topics", "可指导课题方向"],
  ["mentoring_notes", "指导方式与要求"],
  ["achievements", "代表性成果"],
  ["office_hours", "固定答疑时间"],
] as const;

function applyDecision(
  detail: MentorApplicationDetailDto,
  state: MentorApplicationStateDto,
): MentorApplicationDetailDto {
  return {
    ...detail,
    status: state.status,
    version: state.version,
    requested_at: state.requested_at,
    reviewed_at: state.reviewed_at,
    review_comment: state.review_comment,
  };
}

function ApplicationDetail({
  initial,
  onDecided,
}: {
  initial: MentorApplicationDetailDto;
  onDecided: () => void;
}) {
  const [record, setRecord] = useState(initial);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; requestId: string | null } | null>(null);
  const [message, setMessage] = useState("");
  const active = useRef(true);
  const epoch = useRef(getAuthEpoch());
  const pending = record.status === "PENDING";

  function current() {
    return active.current && epoch.current === getAuthEpoch();
  }

  function fail(cause: unknown) {
    if (isApiError(cause) && cause.code === "CONFLICT") {
      setError({ message: "申请状态已改变，请重新读取后再决定。", requestId: cause.requestId });
    } else {
      const view = describeSectionError(cause);
      setError({ message: view.message, requestId: view.requestId });
    }
  }

  async function approve() {
    if (busy || !pending || !current()) return;
    setBusy(true);
    setError(null);
    setMessage("");
    try {
      const result = await approveMentorApplication(record.user_id, record.version);
      if (current()) {
        setRecord((previous) => applyDecision(previous, result));
        setMessage("已通过认定，导师库已更新。");
        onDecided();
      }
    } catch (cause) {
      if (current()) fail(cause);
    } finally {
      if (current()) setBusy(false);
    }
  }

  async function reject() {
    if (busy || !pending || !comment.trim() || !current()) return;
    setBusy(true);
    setError(null);
    setMessage("");
    try {
      const result = await rejectMentorApplication(record.user_id, record.version, comment.trim());
      if (current()) {
        setRecord((previous) => applyDecision(previous, result));
        setMessage("已驳回，并已通知教师修改后重新提交。");
        onDecided();
      }
    } catch (cause) {
      if (current()) fail(cause);
    } finally {
      if (current()) setBusy(false);
    }
  }

  return (
    <section className="panel form ie-draft-form ie-draft-remote" aria-label="导师认定申请详情">
      <h2 className="section-title">档案快照</h2>
      <p role="status" aria-label="导师认定状态">
        {pending ? "等待管理员认定" : record.status === "APPROVED" ? "已通过认定" : "已驳回"}
      </p>
      <p className="field-hint">
        这是教师提交的第 {record.profile_version} 版档案快照，共第 {record.version} 次审核状态。
      </p>
      <dl>
        <div><dt className="field-label">姓名</dt><dd>{record.profile.name}</dd></div>
        <div><dt className="field-label">院系</dt><dd>{record.profile.faculty}</dd></div>
        <div><dt className="field-label">职称</dt><dd>{record.profile.title}</dd></div>
        {DETAIL_ROWS.map(([key, label]) => (
          <div key={key}>
            <dt className="field-label">{label}</dt>
            <dd>{record.profile[key] || "未填写"}</dd>
          </div>
        ))}
        <div>
          <dt className="field-label">每周可指导</dt>
          <dd>{record.profile.weekly_hours} 小时 · {MENTOR_WORK_MODES[record.profile.work_mode]}</dd>
        </div>
        <div>
          <dt className="field-label">指导状态</dt>
          <dd>{MENTOR_STATES[record.profile.guidance_state]}</dd>
        </div>
        <div>
          <dt className="field-label">指导领域</dt>
          <dd>{record.profile.tags.join("、") || "未填写"}</dd>
        </div>
        <div>
          <dt className="field-label">可公开展示材料</dt>
          <dd>{record.profile.has_public_materials ? "是" : "否"}</dd>
        </div>
      </dl>
      {record.review_comment ? (
        <p className="field-hint">审核意见：{record.review_comment}</p>
      ) : null}
      {error ? (
        <div className="alert alert-error" role="alert">
          <p>{error.message}</p>
          {error.requestId ? <p className="req-id">请求 ID：{error.requestId}</p> : null}
        </div>
      ) : null}
      {message ? <p role="status" aria-label="管理员操作结果" className="alert alert-success">{message}</p> : null}
      {pending ? (
        <>
          <div className="field">
            <label className="field-label" htmlFor="mentor-reject-comment">驳回原因</label>
            <textarea
              className="input ie-draft-textarea"
              id="mentor-reject-comment"
              rows={3}
              maxLength={500}
              value={comment}
              disabled={busy}
              placeholder="驳回时必须说明具体修改要求"
              onChange={(event) => setComment(event.target.value)}
            />
          </div>
          <div className="ie-draft-actions">
            <Button disabled={busy} aria-busy={busy} onClick={() => void approve()}>
              {busy ? <span className="spinner" aria-hidden="true" /> : null}
              通过认定
            </Button>
            <Button
              variant="secondary"
              disabled={busy || !comment.trim()}
              onClick={() => void reject()}
            >
              驳回并通知教师
            </Button>
          </div>
        </>
      ) : (
        <p className="field-hint">该申请已处理；教师修改后可重新提交。</p>
      )}
    </section>
  );
}
