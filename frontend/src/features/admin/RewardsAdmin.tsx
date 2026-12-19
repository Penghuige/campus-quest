"use client";
/**
 * RewardsAdmin — the reward-catalogue page (spec §16; plan Task 10
 * step 3/4): catalogue management (create / partial edit of
 * cost/stock/term-limit/time-window / disable) plus the REWARD_REVIEW
 * grant lifecycle (W3's scoped delegation, reason mandatory both ways).
 *
 * Read surface: the admin listing `GET /admin/rewards` returns the FULL
 * catalogue (disabled rows included) with every admin field —
 * requires_manual_review and fulfillment_instructions included — so
 * disabled rows stay visible after reload and edit prefills every
 * managed field. Pages are fetched until the server total is covered
 * (50-row pages).
 *
 * Edit discipline (the backend's presence semantics): absent field =
 * unchanged, explicit null clears a nullable bound.
 */
import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  EmptyState,
  SectionError,
  SectionSkeleton,
} from "@/components/ui/sectionStates";
import { formatDeadlineDateTime, parseServerInstant } from "@/lib/time";
import { COPY_GENERIC_FAIL } from "@/lib/errors";
import { toDatetimeLocalValue } from "./teacherView";
import { Button } from "@/components/ui/button";

import {
  createRewardItem,
  disableRewardItem,
  grantRewardReview,
  listAdminRewardItems,
  listRewardReviewGrants,
  revokeRewardReview,
  updateRewardItem,
  type AdminRewardItemDto,
  type RewardReviewGrantDto,
} from "@/lib/api/admin";
import {
  adminReasonReady,
  describeAdminMutationError,
  EMPTY_REWARD_FORM,
  rewardFormFromCatalogue,
  rewardFormToCreateBody,
  rewardFormToUpdateBody,
  rewardWindowText,
  type RewardEditSource,
  type RewardFormErrors,
  type RewardFormValues,
} from "./adminView";
import {
  TeacherDirectoryStatus,
  TeacherPicker,
  teacherDisplayName,
  useAdminTeachers,
} from "./TeacherPicker";

export function RewardsAdmin() {
  return (
    <>
      <RewardCatalogue />
      <ReviewGrants />
    </>
  );
}

// --- catalogue -----------------------------------------------------------------------------

const CATALOGUE_PAGE_SIZE = 50;

/** Fetch the full admin catalogue across offset pages (disabled rows included). */
async function loadAdminCatalogue(): Promise<AdminRewardItemDto[]> {
  const first = await listAdminRewardItems({
    limit: CATALOGUE_PAGE_SIZE,
    offset: 0,
  });
  const rows = [...first.items];
  while (rows.length < first.total) {
    const page = await listAdminRewardItems({
      limit: CATALOGUE_PAGE_SIZE,
      offset: rows.length,
    });
    if (page.items.length === 0) {
      break;
    }
    rows.push(...page.items);
  }
  return rows;
}

function RewardCatalogue() {
  const [rows, setRows] = useState<AdminRewardItemDto[]>([]);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<unknown>(null);
  const [reloadSeed, setReloadSeed] = useState(0);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<RewardEditSource | null>(null);
  const [disabling, setDisabling] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadAdminCatalogue().then(
      (items) => {
        if (!cancelled) {
          setRows(items);
          setPhase("ready");
        }
      },
      (cause: unknown) => {
        if (!cancelled) {
          setError(cause);
          setPhase("error");
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadSeed]);

  /** Replace a row with its admin VERDICT (patterns §3 — server state at boundaries). */
  const onVerdict = useCallback((verdict: AdminRewardItemDto) => {
    setRows((previous) =>
      previous.map((entry) => (entry.id === verdict.id ? verdict : entry)),
    );
  }, []);

  const onCreated = useCallback((verdict: AdminRewardItemDto) => {
    setCreating(false);
    setRows((previous) => [
      ...previous.filter((entry) => entry.id !== verdict.id),
      verdict,
    ]);
  }, []);

  return (
    <section className="section" aria-label="奖励目录">
      <div className="section-head">
        <h2 className="section-title">奖励目录</h2>
        <div className="row-actions">
          <Button
            variant="ghost"
            onClick={() => {
              setPhase("loading");
              setReloadSeed((seed) => seed + 1);
            }}
          >
            刷新
          </Button>
          <Button
            variant="primary"
            onClick={() => setCreating(true)}
          >
            新建奖励
          </Button>
        </div>
      </div>
      <p className="field-hint">
        目录包含全部奖励（含已下架项目）。积分/库存/限购/时间窗的调整只影响之后的兑换请求，
        已创建的兑换保持原快照。
      </p>
      {phase === "loading" ? (
        <SectionSkeleton lines={6} />
      ) : phase === "error" ? (
        <SectionError
          error={error}
          onRetry={() => {
            setPhase("loading");
            setReloadSeed((seed) => seed + 1);
          }}
          retryLabel="重新加载"
        />
      ) : rows.length === 0 ? (
        <EmptyState title="目录为空" hint="点击「新建奖励」创建第一个兑换奖励" />
      ) : (
        <>
          <p className="table-scroll-hint">左右滑动查看完整表格</p>
          <div className="table-scroll">
            <table className="staff-table" aria-label="奖励目录列表">
              <thead>
                <tr>
                  <th scope="col">名称</th>
                  <th scope="col">积分</th>
                  <th scope="col">库存</th>
                  <th scope="col">学期限购</th>
                  <th scope="col">可用时间窗</th>
                  <th scope="col">状态</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <CatalogueRow
                    key={row.id}
                    row={row}
                    windowText={rewardWindowText(
                      row,
                      (iso) => formatDeadlineDateTime(parseServerInstant(iso)),
                    )}
                    onEdit={() => setEditing(row)}
                    onDisable={() =>
                      setDisabling({ id: row.id, name: row.name })
                    }
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {creating ? (
        <RewardFormDialog
          title="新建奖励"
          submitLabel="创建奖励"
          initial={EMPTY_REWARD_FORM}
          onDone={onCreated}
          onCancel={() => setCreating(false)}
        />
      ) : null}
      {editing !== null ? (
        <RewardFormDialog
          title={`编辑奖励：${editing.name}`}
          submitLabel="保存奖励设置"
          initial={rewardFormFromCatalogue(editing, toDatetimeLocalValue)}
          row={editing}
          onDone={onVerdict}
          onCancel={() => setEditing(null)}
        />
      ) : null}
      {disabling !== null ? (
        <DisableRewardDialog
          target={disabling}
          onDone={onVerdict}
          onCancel={() => setDisabling(null)}
        />
      ) : null}
    </section>
  );
}

function CatalogueRow({
  row,
  windowText,
  onEdit,
  onDisable,
}: {
  row: AdminRewardItemDto;
  windowText: string;
  onEdit: () => void;
  onDisable: () => void;
}) {
  const enabled = row.enabled;
  const stock = row.stock === null ? "不限" : String(row.stock);
  const limit = row.per_user_term_limit === null ? "不限" : String(row.per_user_term_limit);
  return (
    <tr>
      <td className="staff-cell-title">{row.name}</td>
      <td className="meta-num">{row.point_cost}</td>
      <td className="meta-num">{stock}</td>
      <td className="meta-num">{limit}</td>
      <td>{windowText}</td>
      <td>
        <div className="row-actions">
          <span className={`badge badge-${enabled ? "success" : "muted"}`}>
            {enabled ? "上架" : "已下架"}
          </span>
          {row.requires_manual_review ? (
            <span className="badge badge-info">人工审核</span>
          ) : null}
        </div>
      </td>
      <td>
        <div className="row-actions">
          <Button variant="secondary" onClick={onEdit}>
            编辑
          </Button>
          {enabled ? (
            <Button variant="danger" onClick={onDisable}>
              下架
            </Button>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

/** Shared create/edit dialog (every managed field prefilled from the admin row; reason mandatory). */
function RewardFormDialog({
  title,
  submitLabel,
  initial,
  row,
  onDone,
  onCancel,
}: {
  title: string;
  submitLabel: string;
  initial: RewardFormValues;
  row?: RewardEditSource;
  onDone: (verdict: AdminRewardItemDto) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<RewardFormValues>(initial);
  const [errors, setErrors] = useState<RewardFormErrors>({});
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  function set<K extends keyof RewardFormValues>(key: K, value: RewardFormValues[K]) {
    setValues((previous) => ({ ...previous, [key]: value }));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) {
      return;
    }
    if (!adminReasonReady(values.reason)) {
      setReasonError("操作原因必填（将记入审计日志）");
      return;
    }
    setReasonError(null);
    if (row === undefined) {
      const result = rewardFormToCreateBody(values);
      setErrors(result.errors);
      if (!result.ok || result.body === undefined) {
        return;
      }
      setBusy(true);
      setError(null);
      try {
        onDone(await createRewardItem(result.body));
      } catch (cause) {
        setError(cause);
      } finally {
        setBusy(false);
      }
      return;
    }
    const result = rewardFormToUpdateBody(values, row);
    setErrors(result.errors);
    if (!result.ok || result.body === undefined) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onDone(await updateRewardItem(row.id, result.body));
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  const errorView =
    error !== null
      ? describeAdminMutationError(error, COPY_GENERIC_FAIL)
      : null;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) {
          onCancel();
        }
      }}
    >
      <DialogContent
        asChild
        size="wide"
        aria-labelledby="reward-form-title"
        onPointerDownOutside={(event) => {
          // Deliberate: no backdrop-click close.
          event.preventDefault();
        }}
      >
        <form onSubmit={onSubmit} noValidate>
          <DialogTitle id="reward-form-title">{title}</DialogTitle>
          <div className="form-grid">
            <div className="field">
              <label className="field-label" htmlFor="reward-name">名称</label>
              <input
                id="reward-name"
                className="input"
                value={values.name}
                onChange={(event) => set("name", event.target.value)}
                aria-invalid={errors.name !== undefined}
                disabled={busy}
                required
              />
              {errors.name !== undefined ? <p className="field-error">{errors.name}</p> : null}
            </div>
            <div className="field">
              <label className="field-label" htmlFor="reward-cost">兑换积分</label>
              <input
                id="reward-cost"
                className="input"
                inputMode="numeric"
                value={values.pointCost}
                onChange={(event) => set("pointCost", event.target.value)}
                aria-invalid={errors.pointCost !== undefined}
                disabled={busy}
                required
              />
              {errors.pointCost !== undefined ? (
                <p className="field-error">{errors.pointCost}</p>
              ) : null}
            </div>
            <div className="field">
              <label className="field-label" htmlFor="reward-stock">库存（留空 = 不限）</label>
              <input
                id="reward-stock"
                className="input"
                inputMode="numeric"
                value={values.stock}
                onChange={(event) => set("stock", event.target.value)}
                aria-invalid={errors.stock !== undefined}
                disabled={busy}
              />
              {errors.stock !== undefined ? <p className="field-error">{errors.stock}</p> : null}
            </div>
            <div className="field">
              <label className="field-label" htmlFor="reward-term-limit">
                学期限购（留空 = 不限）
              </label>
              <input
                id="reward-term-limit"
                className="input"
                inputMode="numeric"
                value={values.perUserTermLimit}
                onChange={(event) => set("perUserTermLimit", event.target.value)}
                aria-invalid={errors.perUserTermLimit !== undefined}
                disabled={busy}
              />
              {errors.perUserTermLimit !== undefined ? (
                <p className="field-error">{errors.perUserTermLimit}</p>
              ) : null}
            </div>
            <div className="field">
              <label className="field-label" htmlFor="reward-from">可用起（留空 = 不限）</label>
              <input
                id="reward-from"
                className="input"
                type="datetime-local"
                value={values.availableFromLocal}
                onChange={(event) => set("availableFromLocal", event.target.value)}
                disabled={busy}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="reward-until">可用止（留空 = 不限）</label>
              <input
                id="reward-until"
                className="input"
                type="datetime-local"
                value={values.availableUntilLocal}
                onChange={(event) => set("availableUntilLocal", event.target.value)}
                disabled={busy}
              />
            </div>
          </div>
          {errors.window !== undefined ? <p className="field-error">{errors.window}</p> : null}
          <div className="field">
            <label className="field-label" htmlFor="reward-description">描述（选填）</label>
            <textarea
              id="reward-description"
              className="input"
              rows={2}
              value={values.description}
              onChange={(event) => set("description", event.target.value)}
              disabled={busy}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="reward-instructions">
              发放说明（选填，学生兑换后可见）
            </label>
            <textarea
              id="reward-instructions"
              className="input"
              rows={2}
              value={values.fulfillmentInstructions}
              onChange={(event) => set("fulfillmentInstructions", event.target.value)}
              disabled={busy}
            />
          </div>
          <div className="field">
            <label className="field-hint">
              <input
                type="checkbox"
                checked={values.requiresManualReview}
                onChange={(event) => set("requiresManualReview", event.target.checked)}
                disabled={busy}
              />{" "}
              需要人工审核兑换
            </label>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="reward-reason">操作原因</label>
            <textarea
              id="reward-reason"
              className="input"
              rows={2}
              value={values.reason}
              onChange={(event) => {
                set("reason", event.target.value);
                if (reasonError !== null) {
                  setReasonError(null);
                }
              }}
              aria-invalid={reasonError !== null}
              disabled={busy}
              required
            />
            {reasonError !== null ? <p className="field-error">{reasonError}</p> : null}
          </div>
          {errorView !== null ? (
            <div className="alert alert-error" role="alert">
              <p>
                <span className="alert-marker" aria-hidden="true">!</span>
                {errorView.message}
              </p>
              {errorView.requestId !== null ? (
                <p className="req-id">请求 ID：{errorView.requestId}</p>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="submit" variant="primary" disabled={busy} aria-busy={busy}>
              {busy ? <span className="spinner" aria-hidden="true" /> : null}
              <span>{submitLabel}</span>
            </Button>
            <Button variant="secondary" onClick={onCancel} disabled={busy}>
              取消
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** 下架 — the dedicated, reason-requiring transition (idempotent replay server-side). */
function DisableRewardDialog({
  target,
  onDone,
  onCancel,
}: {
  target: { id: string; name: string };
  onDone: (verdict: AdminRewardItemDto) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) {
      return;
    }
    if (!adminReasonReady(reason)) {
      setFieldError("下架原因必填（将记入审计日志）");
      return;
    }
    setFieldError(null);
    setBusy(true);
    setError(null);
    try {
      onDone(await disableRewardItem(target.id, reason.trim()));
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  const errorView =
    error !== null
      ? describeAdminMutationError(error, COPY_GENERIC_FAIL)
      : null;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) {
          onCancel();
        }
      }}
    >
      <DialogContent
        asChild
        aria-labelledby="reward-disable-title"
        onPointerDownOutside={(event) => {
          // Deliberate: no backdrop-click close.
          event.preventDefault();
        }}
      >
        <form onSubmit={onSubmit} noValidate>
          <DialogTitle id="reward-disable-title">下架奖励</DialogTitle>
          <p className="report-target">
            下架后「{target.name}」不再对学生可见、不能发起新兑换；已创建的兑换保持原快照并继续处理。
            下架原因必填并记入审计日志。
          </p>
          <div className="field">
            <label className="field-label" htmlFor="reward-disable-reason">下架原因</label>
            <textarea
              id="reward-disable-reason"
              className="input"
              rows={3}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                if (fieldError !== null) {
                  setFieldError(null);
                }
              }}
              aria-invalid={fieldError !== null}
              disabled={busy}
              required
            />
            {fieldError !== null ? <p className="field-error">{fieldError}</p> : null}
          </div>
          {errorView !== null ? (
            <div className="alert alert-error" role="alert">
              <p>
                <span className="alert-marker" aria-hidden="true">!</span>
                {errorView.message}
              </p>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="submit" variant="danger" disabled={busy} aria-busy={busy}>
              {busy ? <span className="spinner" aria-hidden="true" /> : null}
              <span>确认下架</span>
            </Button>
            <Button variant="secondary" onClick={onCancel} disabled={busy}>
              取消
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- review grants (W3 scoped delegation) --------------------------------------------------

const GRANTS_PAGE_SIZE = 50;

async function loadAllGrants(): Promise<RewardReviewGrantDto[]> {
  const first = await listRewardReviewGrants({ limit: GRANTS_PAGE_SIZE, offset: 0 });
  const rows = [...first.items];
  while (rows.length < first.total && rows.length < 500) {
    const page = await listRewardReviewGrants({
      limit: GRANTS_PAGE_SIZE,
      offset: rows.length,
    });
    if (page.items.length === 0) {
      break;
    }
    rows.push(...page.items);
  }
  return rows;
}

function ReviewGrants() {
  const directory = useAdminTeachers();
  const [grants, setGrants] = useState<RewardReviewGrantDto[]>([]);
  const [grantsPhase, setGrantsPhase] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [grantsError, setGrantsError] = useState<unknown>(null);
  const [grantsSeed, setGrantsSeed] = useState(0);
  const [selectedTeacherId, setSelectedTeacherId] = useState("");
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState<RewardReviewGrantDto | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadAllGrants().then(
      (rows) => {
        if (!cancelled) {
          setGrants(rows);
          setGrantsPhase("ready");
        }
      },
      (cause: unknown) => {
        if (!cancelled) {
          setGrantsError(cause);
          setGrantsPhase("error");
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [grantsSeed]);

  const refreshGrants = useCallback(() => {
    setGrantsPhase("loading");
    setGrantsSeed((seed) => seed + 1);
  }, []);

  const teachers =
    directory.state.phase === "ready" ? directory.state.teachers : [];
  const selectedTeacher =
    teachers.find((teacher) => teacher.id === selectedTeacherId) ?? null;
  const alreadyGranted =
    selectedTeacherId !== "" &&
    grants.some((grant) => grant.teacher_id === selectedTeacherId);

  async function onGrant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) {
      return;
    }
    if (selectedTeacherId.length === 0) {
      setFieldError("请选择要授权的教师");
      return;
    }
    if (!adminReasonReady(reason)) {
      setFieldError("操作原因必填（将记入审计日志）");
      return;
    }
    setFieldError(null);
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await grantRewardReview(selectedTeacherId, reason.trim());
      setNote("已授予审阅权限，当前授权列表已刷新。");
      setReason("");
      setSelectedTeacherId("");
      refreshGrants();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  const errorView =
    error !== null
      ? describeAdminMutationError(error, COPY_GENERIC_FAIL)
      : null;

  return (
    <section className="section" aria-label="审阅授权管理">
      <div className="section-head">
        <h2 className="section-title">兑换审阅授权</h2>
        <Button variant="ghost" onClick={refreshGrants}>
          刷新
        </Button>
      </div>
      <p className="field-hint">
        将全局兑换审阅权限授予教师（被授权教师可处理兑换审核队列）；撤销立即生效。
        授权与撤销的记录见审计日志。
      </p>

      <div className="workbench-columns">
        <form className="panel moderation-panel" onSubmit={onGrant} noValidate>
          <h4 className="section-title">授予审阅权限</h4>
          <TeacherDirectoryStatus state={directory.state} retry={directory.retry}>
            {(teacherRows, truncated) => (
              <TeacherPicker
                id="grant-teacher"
                label="选择教师"
                teachers={teacherRows}
                value={selectedTeacherId}
                onChange={(teacherId) => {
                  setSelectedTeacherId(teacherId);
                  if (fieldError !== null) {
                    setFieldError(null);
                  }
                }}
                disabled={busy}
                hint={
                  truncated
                    ? "教师账号较多，已加载前 500 位；可用搜索定位目标教师。"
                    : "按昵称或账号搜索教师，无需手动填写用户 ID。"
                }
              />
            )}
          </TeacherDirectoryStatus>
          {alreadyGranted && selectedTeacher !== null ? (
            <p className="field-hint">
              {teacherDisplayName(selectedTeacher)} 已获得审阅权限，可在下方「当前已授权」中撤销。
            </p>
          ) : null}
          <div className="field">
            <label className="field-label" htmlFor="grant-reason">
              操作原因
            </label>
            <textarea
              id="grant-reason"
              className="input"
              rows={2}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                if (fieldError !== null) {
                  setFieldError(null);
                }
              }}
              aria-invalid={fieldError !== null}
              disabled={busy}
              required
            />
            {fieldError !== null ? <p className="field-error">{fieldError}</p> : null}
          </div>
          {note !== null ? (
            <div className="alert alert-success" role="status">
              <p>{note}</p>
            </div>
          ) : null}
          {errorView !== null ? (
            <div className="alert alert-error" role="alert">
              <p>
                <span className="alert-marker" aria-hidden="true">!</span>
                {errorView.message}
              </p>
              {errorView.requestId !== null ? (
                <p className="req-id">请求 ID：{errorView.requestId}</p>
              ) : null}
            </div>
          ) : null}
          <div className="dialog-actions">
            <Button
              type="submit"
              variant="primary"
              disabled={busy || selectedTeacherId === "" || alreadyGranted}
              aria-busy={busy}
            >
              {busy ? <span className="spinner" aria-hidden="true" /> : null}
              <span>确认授予</span>
            </Button>
          </div>
        </form>

        <div className="panel moderation-panel">
          <h4 className="section-title">当前已授权</h4>
          {grantsPhase === "loading" ? (
            <SectionSkeleton lines={3} />
          ) : grantsPhase === "error" ? (
            <SectionError
              error={grantsError}
              onRetry={refreshGrants}
              retryLabel="重新加载授权列表"
            />
          ) : grants.length === 0 ? (
            <p className="field-hint">当前没有教师拥有兑换审阅权限。</p>
          ) : (
            <ul className="grant-list" aria-label="当前已授权教师">
              {grants.map((grant) => {
                const directoryRow =
                  teachers.find((teacher) => teacher.id === grant.teacher_id) ?? null;
                const name =
                  grant.nickname ??
                  (directoryRow !== null
                    ? teacherDisplayName(directoryRow)
                    : "教师");
                const username = directoryRow?.username ?? null;
                return (
                  <li key={grant.teacher_id} className="grant-row">
                    <span className="grant-name">
                      {name}
                      {username !== null && username !== name ? (
                        <span className="picker-selected-meta">（{username}）</span>
                      ) : null}
                    </span>
                    <span className="field-hint">
                      授权于{" "}
                      {formatDeadlineDateTime(parseServerInstant(grant.granted_at))}
                    </span>
                    <Button
                      variant="danger"
                      onClick={() => setRevoking(grant)}
                      disabled={busy}
                    >
                      撤销
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {revoking !== null ? (
        <RevokeGrantDialog
          grant={revoking}
          displayName={
            revoking.nickname ??
            (teachers.find((teacher) => teacher.id === revoking.teacher_id)
              ? teacherDisplayName(
                  teachers.find((teacher) => teacher.id === revoking.teacher_id)!,
                )
              : "该教师")
          }
          onDone={() => {
            setRevoking(null);
            setNote("已撤销审阅权限，当前授权列表已刷新。");
            refreshGrants();
          }}
          onCancel={() => setRevoking(null)}
        />
      ) : null}
    </section>
  );
}

function RevokeGrantDialog({
  grant,
  displayName,
  onDone,
  onCancel,
}: {
  grant: RewardReviewGrantDto;
  displayName: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) {
      return;
    }
    if (!adminReasonReady(reason)) {
      setFieldError("撤销原因必填（将记入审计日志）");
      return;
    }
    setFieldError(null);
    setBusy(true);
    setError(null);
    try {
      await revokeRewardReview(grant.teacher_id, reason.trim());
      onDone();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  const errorView =
    error !== null
      ? describeAdminMutationError(error, COPY_GENERIC_FAIL)
      : null;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) {
          onCancel();
        }
      }}
    >
      <DialogContent
        asChild
        aria-labelledby="revoke-grant-title"
        onPointerDownOutside={(event) => {
          // Deliberate: no backdrop-click close.
          event.preventDefault();
        }}
      >
        <form onSubmit={onSubmit} noValidate>
          <DialogTitle id="revoke-grant-title">撤销审阅权限</DialogTitle>
          <p className="report-target">
            撤销后 {displayName} 将不能再处理兑换审核队列；撤销立即生效并记入审计日志。
          </p>
          <div className="field">
            <label className="field-label" htmlFor="revoke-grant-reason">
              撤销原因
            </label>
            <textarea
              id="revoke-grant-reason"
              className="input"
              rows={3}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                if (fieldError !== null) {
                  setFieldError(null);
                }
              }}
              aria-invalid={fieldError !== null}
              disabled={busy}
              required
            />
            {fieldError !== null ? <p className="field-error">{fieldError}</p> : null}
          </div>
          {errorView !== null ? (
            <div className="alert alert-error" role="alert">
              <p>
                <span className="alert-marker" aria-hidden="true">!</span>
                {errorView.message}
              </p>
              {errorView.requestId !== null ? (
                <p className="req-id">请求 ID：{errorView.requestId}</p>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="submit" variant="danger" disabled={busy} aria-busy={busy}>
              {busy ? <span className="spinner" aria-hidden="true" /> : null}
              <span>确认撤销</span>
            </Button>
            <Button variant="secondary" onClick={onCancel} disabled={busy}>
              取消
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}