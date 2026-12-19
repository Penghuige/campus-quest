"use client";
/**
 * Claim detail island (patterns §8 "Claim and Submission detail"
 * archetype): task title + the ASSIGNED platform/keyword, deadline
 * countdown, reward status, the upload/version area with its validation
 * report, and the revision banner. Own-claims-only surface: the claim is
 * resolved from the owner-scoped `/me/claims` history — a claim id that
 * is not the viewer's own simply never appears (404-shaped empty state),
 * and a non-student account gets the 403-shaped explanation.
 *
 * SERVER-AUTHORITATIVE boundaries (spec §9.3; patterns §3/§14):
 * - the countdown is display-only; when it crosses zero the view
 *   REFETCHES the claim instead of locally setting EXPIRED;
 * - every status/reward figure renders from server fields verbatim.
 *
 * Contract note: `/me/claims` now carries revision deadline, reward-lock
 * projection and terminal timestamps; the submission-history endpoint
 * supplies versions, filenames, validation/review outcomes and teacher
 * notes for both active and completed claims.
 */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { EmptyState, SectionError } from "@/components/ui/sectionStates";
import { isApiError } from "@/lib/errors";
import {
  countdownFrom,
  formatDeadlineDateTime,
  formatDeadlineSummary,
  parseServerInstant,
} from "@/lib/time";
import {
  abandonClaim,
  listClaimSubmissions,
  listMyClaims,
  type ClaimSubmissionDto,
  type MyClaimDto,
} from "@/lib/api/tasks";
import {
  claimStatusView,
  isRevisionClaim,
  NEAR_CUTOFF_MS,
} from "@/lib/tasks/display";
import { useNow } from "@/lib/useNow";

import { describeSubmissionError } from "./submissionErrors";
import {
  getSubmissionDownloadUrl,
  getValidation,
  type ValidationDto,
} from "@/lib/api/submissions";
import { ClaimSteps } from "./ClaimSteps";
import { RewardStatus } from "./RewardStatus";
import { SubmissionHistory } from "./SubmissionHistory";
import { UploadPanel } from "./UploadPanel";
import { ValidationReport } from "./ValidationReport";

/** History page size and walk bound for resolving one claim by id. */
const CLAIMS_PAGE_LIMIT = 50;
const MAX_CLAIM_PAGES = 10;

/** The server's own student-abandonable set (backend ABANDONABLE_STATUSES). */
function isAbandonable(status: string): boolean {
  return status === "CLAIMED" || status === "REVISION_REQUIRED";
}

/** The server's own submittable set (backend SUBMITTABLE_STATUSES). */
function isSubmittable(status: string): boolean {
  return status === "CLAIMED" || status === "REVISION_REQUIRED";
}

/** Resolve one own claim from the /me/claims history (bounded walk). */
async function findOwnClaim(claimId: string): Promise<MyClaimDto | null> {
  for (let page = 0; page < MAX_CLAIM_PAGES; page += 1) {
    const result = await listMyClaims({
      limit: CLAIMS_PAGE_LIMIT,
      offset: page * CLAIMS_PAGE_LIMIT,
    });
    const found = result.items.find((claim) => claim.claim_id === claimId);
    if (found !== undefined) {
      return found;
    }
    if ((page + 1) * CLAIMS_PAGE_LIMIT >= result.total) {
      return null;
    }
  }
  return null;
}
import { Button } from "@/components/ui/button";
import { usePlatformNames } from "@/lib/platforms/platformDictionary";
import { platformDisplayName } from "@/lib/platforms/platformView";

export function ClaimDetailView({ claimId }: { claimId: string }) {
  const [claim, setClaim] = useState<MyClaimDto | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "denied" | "error">(
    "loading",
  );
  const [error, setError] = useState<unknown>(null);
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const now = useNow(1_000);

  // The effect only STARTS the load (setState lands in async callbacks —
  // the lint-shaped pattern `useSection` documents); the loading phase is
  // the useState initializer on mount, and `retry` re-enters it from the
  // event handler.
  useEffect(() => {
    let cancelled = false;
    findOwnClaim(claimId).then(
      (found) => {
        if (cancelled) {
          return;
        }
        if (found !== null) {
          setClaim(found);
          setPhase("ready");
        } else {
          setPhase("missing");
        }
      },
      (cause: unknown) => {
        if (cancelled) {
          return;
        }
        setError(cause);
        setPhase(
          isApiError(cause) &&
            (cause.code === "PERMISSION_DENIED" || cause.code === "AUTHENTICATION_REQUIRED")
            ? "denied"
            : "error",
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [claimId, reloadAttempt]);

  /** Silent boundary refetch (deadline cross, upload transitions, abandon). */
  const refetchClaim = useCallback(() => {
    findOwnClaim(claimId).then(
      (found) => {
        if (found !== null) {
          setClaim(found);
          setPhase("ready");
        }
      },
      () => {},
    );
  }, [claimId]);

  // Step 5: when the local countdown crosses the grace deadline, refetch
  // the authoritative claim — never locally set EXPIRED (spec §9.3).
  const graceExpiredRef = useRef(false);
  const graceDeadlineMs =
    claim !== null ? parseServerInstant(claim.grace_deadline_at) : null;
  useEffect(() => {
    if (graceDeadlineMs === null || phase !== "ready") {
      return;
    }
    const expired = countdownFrom(graceDeadlineMs, now).expired;
    if (expired && !graceExpiredRef.current) {
      graceExpiredRef.current = true;
      refetchClaim();
    }
  }, [now, graceDeadlineMs, phase, refetchClaim]);

  if (phase === "loading") {
    return (
      <div className="claim-detail">
        <span className="skeleton skeleton-line" style={{ width: "55%" }} />
        <span className="skeleton skeleton-line" data-width="narrow" />
        <span className="skeleton skeleton-block" />
      </div>
    );
  }

  if (phase === "denied") {
    return (
      <div className="claim-detail">
        <EmptyState
          title="仅学生账号可查看任务领取记录"
          hint="这个页面展示的是学生的任务领取与提交进度"
        >
          <Link className="link" href="/">
            返回首页
          </Link>
        </EmptyState>
      </div>
    );
  }

  if (phase === "missing") {
    return (
      <div className="claim-detail">
        <EmptyState
          title="未找到这条领取记录"
          hint="它可能不属于当前登录的账号，或链接有误"
        >
          <Link className="link" href="/">
            返回首页
          </Link>
        </EmptyState>
      </div>
    );
  }

  if (phase === "error" || claim === null) {
    return (
      <div className="claim-detail">
        <SectionError
          error={error}
          onRetry={() => {
            // The handler (not the effect) re-enters the loading phase.
            setPhase("loading");
            setReloadAttempt((value) => value + 1);
          }}
          retryLabel="重新加载"
        />
        <Link className="link back-link" href="/">
          返回首页
        </Link>
      </div>
    );
  }

  return (
    <ClaimDetailReady
      claim={claim}
      nowMs={now}
      onClaimChanged={refetchClaim}
    />
  );
}

function ClaimDetailReady({
  claim,
  nowMs,
  onClaimChanged,
}: {
  claim: MyClaimDto;
  nowMs: number;
  onClaimChanged: () => void;
}) {
  const platformNames = usePlatformNames();
  const status = claimStatusView(claim.status);
  const deadlineMs = parseServerInstant(claim.deadline_at);
  const graceMs = parseServerInstant(claim.grace_deadline_at);
  const parts = countdownFrom(deadlineMs, nowMs);
  const urgency = nowMs >= graceMs ? "closed" : parts.expired ? "closed" : parts.totalMs <= NEAR_CUTOFF_MS ? "near" : "none";
  const revision = isRevisionClaim(claim.status);

  // Defect #15 (QA 2026-10-03): the LAST submission's validation is a
  // cold-load concern too — the live upload flow used to be the only
  // place the failure report existed. With latest_submission_id on
  // the claim DTO the revisit (re-login, refresh, another device) can
  // fetch it. The fetched row is KEYED by its submission id and the
  // rendered value derives from a key match — no effect-body setState
  // reset, and a fetch failure just leaves the report absent (the
  // backend intent gate stays the verdict everywhere).
  const [fetchedValidation, setFetchedValidation] = useState<{
    submissionId: string;
    validation: ValidationDto;
  } | null>(null);
  useEffect(() => {
    const submissionId = claim.latest_submission_id;
    if (submissionId === null) {
      return;
    }
    let cancelled = false;
    getValidation(submissionId).then(
      (validation) => {
        if (!cancelled) {
          setFetchedValidation({ submissionId, validation });
        }
      },
      () => {
        /* absent report — the banner/report simply stay implicit */
      },
    );
    return () => {
      cancelled = true;
    };
  }, [claim.claim_id, claim.latest_submission_id]);
  const lastValidation =
    fetchedValidation !== null &&
    fetchedValidation.submissionId === claim.latest_submission_id
      ? fetchedValidation.validation
      : null;

  // The revision's SOURCE: a failed machine validation on the last
  // submission means the machine (not a teacher) demanded the rework.
  const machineFailed =
    lastValidation?.validation_status === "VALIDATION_FAILED";

  const [submissionState, setSubmissionState] = useState<{
    status: "loading" | "ready" | "error";
    items: ClaimSubmissionDto[];
    error: unknown;
  }>({ status: "loading", items: [], error: null });
  const [submissionReload, setSubmissionReload] = useState(0);
  useEffect(() => {
    let cancelled = false;
    listClaimSubmissions(claim.claim_id, { limit: 50 }).then(
      (page) => {
        if (!cancelled) {
          setSubmissionState({ status: "ready", items: page.items, error: null });
        }
      },
      (cause: unknown) => {
        if (!cancelled) {
          setSubmissionState({ status: "error", items: [], error: cause });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [claim.claim_id, claim.latest_submission_id, claim.status, submissionReload]);
  const latestSubmission = submissionState.items[0] ?? null;

  async function downloadSubmission(submissionId: string): Promise<void> {
    const download = await getSubmissionDownloadUrl(submissionId);
    const anchor = document.createElement("a");
    anchor.href = download.url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.click();
  }

  return (
    <div className="claim-detail">
      <div className="page-head">
        <div className="page-head-copy">
          <h1 className="task-detail-title page-title">{claim.task_title}</h1>
          <div className="task-detail-badges">
            <span className={`badge badge-${status.tone}`}>{status.label}</span>
            {machineFailed && !revision ? (
              <span className="badge badge-danger">上次校验未通过</span>
            ) : null}
            {urgency === "near" && !revision ? (
              <span className="badge badge-warning">临近截止</span>
            ) : null}
            {urgency === "closed" && !revision ? (
              <span className="badge badge-danger">已截止</span>
            ) : null}
          </div>
          <ClaimSteps status={claim.status} />
        </div>
        <div className="claim-head-links">
          <Link className="link back-link" href="/claims">
            我的任务
          </Link>
          <Link className="link back-link" href="/tasks">
            返回协作广场
          </Link>
        </div>
      </div>

      {/* Plan 11 mid-pass review P1: when a revision is required, the
          revision context comes FIRST and owns the visual priority —
          the neutral assignment facts follow, not the reverse. */}
      {revision ? (
        <RevisionBanner
          machineFailed={machineFailed}
          revisionDeadlineAt={claim.revision_deadline_at}
          teacherNote={latestSubmission?.review_note ?? null}
          nowMs={nowMs}
        />
      ) : null}

      <section className="claim-panel" aria-label="分配给你的任务单元">
        <h2 className="claim-panel-title">分配给你的任务单元</h2>
        <div className="assignment-grid">
          <div className="assignment-item">
            <span className="assignment-label">平台</span>
            <span className="assignment-value">{platformDisplayName(claim.platform, platformNames)}</span>
          </div>
          <div className="assignment-item">
            <span className="assignment-label">关键词</span>
            <span className="assignment-value mono">{claim.keyword}</span>
          </div>
          <div className="assignment-item">
            <span className="assignment-label">领取时间</span>
            <span className="assignment-value">
              {formatDeadlineDateTime(parseServerInstant(claim.claimed_at))}
            </span>
          </div>
        </div>
        <p className="deadline-line" data-urgency={urgency} suppressHydrationWarning>
          截止 {formatDeadlineSummary(deadlineMs, nowMs)}
        </p>
        <p className="progress-note" suppressHydrationWarning>
          超过截止时间后至 {formatDeadlineDateTime(graceMs)} 仍可提交，积分按实际提交时间结算。
        </p>
      </section>

      <RewardStatus claim={claim} nowMs={nowMs} machineFailed={machineFailed} />

      <SubmissionHistory
        items={submissionState.items}
        loading={submissionState.status === "loading" && submissionState.items.length === 0}
        error={
          submissionState.status === "error"
            ? "提交记录加载失败，请稍后重试。"
            : null
        }
        onRetry={() => {
          setSubmissionState({ status: "loading", items: [], error: null });
          setSubmissionReload((value) => value + 1);
        }}
        onDownload={downloadSubmission}
      />

      {!isSubmittable(claim.status) && lastValidation?.report != null ? (
        <section className="section" aria-label="最新提交的校验报告">
          <h2 className="section-title">最新提交的校验报告</h2>
          <ValidationReport report={lastValidation.report} />
        </section>
      ) : null}

      {isSubmittable(claim.status) ? (
        <>
          <UploadPanel
            claimId={claim.claim_id}
            taskId={claim.task_id}
            onClaimChanged={onClaimChanged}
            allowedTypes={claim.allowed_file_types}
          />
          {/* The rework target: WHAT failed last time rides directly
              under the re-upload panel (defect #15 — the report was
              previously unreachable after the live flow ended). */}
          {machineFailed && lastValidation?.report != null ? (
            <section className="section" aria-label="上次提交的校验报告">
              <h2 className="section-title">上次提交未通过机器校验</h2>
              <p className="field-hint">
                按报告修正后重新上传；审核只看最新版本。
              </p>
              <ValidationReport report={lastValidation.report} />
            </section>
          ) : null}
        </>
      ) : (
        <ClosedStateNote status={claim.status} terminalAt={claim.terminal_at} />
      )}

      {isAbandonable(claim.status) ? (
        <AbandonControl claimId={claim.claim_id} onAbandoned={onClaimChanged} />
      ) : null}
    </div>
  );
}

/**
 * Revision banner (spec §11.3/§11.4): the teacher returned the claim;
 * the PROVISIONAL reward lock SURVIVES (server behavior) and a corrected
 * version uploads through the normal panel. The revision deadline and
 * teacher note are not part of the /me/claims contract yet.
 */
function RevisionBanner({
  machineFailed,
  revisionDeadlineAt,
  teacherNote,
  nowMs,
}: {
  machineFailed: boolean;
  revisionDeadlineAt: string | null;
  teacherNote: string | null;
  nowMs: number;
}) {
  // The revision's two sources read differently (defect #15): a
  // machine validation failure names the machine (no teacher ever
  // saw it); the teacher return keeps the original wording.
  const note = teacherNote !== null && teacherNote.trim() !== "" ? teacherNote : null;
  return (
    <div className="alert alert-warning" role="status">
      <p>
        <span className="alert-marker" aria-hidden="true">
          !
        </span>
        {machineFailed
          ? "上次提交未通过机器校验，请按校验报告修正后重新上传"
          : "老师已退回修改，奖励档位已保留"}
      </p>
      <p className="field-hint" suppressHydrationWarning>
        {revisionDeadlineAt !== null
          ? `请在 ${formatDeadlineSummary(parseServerInstant(revisionDeadlineAt), nowMs)} 前完成修正并重新提交。`
          : machineFailed
            ? "上传修正后的新版本；旧版本自动作废。"
            : "请在修改期限内完成修正，逾期不能再上传。"}
      </p>
      {!machineFailed && note !== null ? (
        <div className="submission-review-note">
          <span className="field-label">老师批注</span>
          <p>{note}</p>
        </div>
      ) : null}
    </div>
  );
}

function ClosedStateNote({
  status,
  terminalAt,
}: {
  status: string;
  terminalAt: string | null;
}) {
  if (status === "UNDER_REVIEW" || status === "VALIDATING") {
    return (
      <section className="section" aria-label="提交状态">
        <h2 className="section-title">提交状态</h2>
        <p className="progress-note">
          已提交，等待老师审核。审核结果会更新任务状态。可在上方「提交记录」查看已上传文件与校验结果。
        </p>
      </section>
    );
  }
  if (status === "COMPLETED") {
    return (
      <section className="section" aria-label="提交状态">
        <h2 className="section-title">提交状态</h2>
        <p className="progress-note">
          任务已完成，积分已发放。
          {terminalAt !== null
            ? `完成时间：${formatDeadlineDateTime(parseServerInstant(terminalAt))}。`
            : ""}
          提交版本与老师批注可在上方「提交记录」查看。
        </p>
      </section>
    );
  }
  return (
    <section className="section" aria-label="提交状态">
      <h2 className="section-title">提交状态</h2>
      <p className="progress-note">任务已结束，无法再提交。</p>
    </section>
  );
}

/**
 * Abandon action (spec §8.5): explicit two-step confirmation, and the
 * claim leaves the UI only when the SERVER confirms ABANDONED (patterns
 * §7 — no optimistic removal). ABANDON_LIMIT_REACHED renders typed copy
 * and the claim stays exactly as it was.
 */
function AbandonControl({
  claimId,
  onAbandoned,
}: {
  claimId: string;
  onAbandoned: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ message: string; requestId: string | null } | null>(
    null,
  );

  const onConfirm = useCallback(async () => {
    setBusy(true);
    setFailure(null);
    try {
      await abandonClaim(claimId);
      setConfirming(false);
      // Authoritative confirmation arrived — refetch the claim state.
      onAbandoned();
    } catch (error) {
      setFailure(describeSubmissionError(error));
    } finally {
      setBusy(false);
    }
  }, [claimId, onAbandoned]);

  return (
    <section className="section abandon-block" aria-label="放弃任务">
      {confirming ? (
        // Inline two-step confirm (patterns §10: short focused
        // confirmation; no modal layer is installed, and the buttons
        // themselves carry the semantics).
        <div className="alert alert-warning">
          <p>确认放弃这个任务？放弃会释放任务单元，今天放弃次数有限。</p>
          <p>
            <Button
              variant="danger"
              onClick={() => void onConfirm()}
              disabled={busy}
              aria-busy={busy}
            >
              {busy ? <span className="spinner" aria-hidden="true" /> : null}
              确认放弃
            </Button>{" "}
            <Button
              variant="secondary"
              onClick={() => setConfirming(false)}
              disabled={busy}
            >
              取消
            </Button>
          </p>
        </div>
      ) : (
        <p>
          <Button variant="danger" onClick={() => setConfirming(true)}>
            放弃任务
          </Button>
        </p>
      )}
      {failure !== null ? (
        <div className="alert alert-error" role="alert">
          <p>
            <span className="alert-marker" aria-hidden="true">
              !
            </span>
            {failure.message}
          </p>
          {failure.requestId !== null ? (
            <p className="req-id">请求 ID：{failure.requestId}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
