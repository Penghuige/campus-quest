"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { SectionError, SectionSkeleton } from "@/components/ui/sectionStates";
import { useSection } from "@/lib/useSection";
import { listAdminUsers, type AdminUserDto } from "@/lib/api/admin";
import { roleLabel, userStatusView } from "@/lib/userLabels";
import { AuthField } from "@/components/forms/AuthField";
import { useSession } from "@/lib/session";
import { getAuthEpoch } from "@/lib/accessToken";
import { getOperationsGrant, saveOperationsGrant, type OperationsGrantDto } from "./operationsApi";
import { operationsMutationError } from "./operationsForm";

/** Safe directory cap: enough for a realistic campus roster without unbounded loops. */
const ACCOUNT_PAGE_LIMIT = 50;
const ACCOUNT_CAP = 2000;
const RESULT_DISPLAY_CAP = 60;

function accountDisplayName(user: Pick<AdminUserDto, "nickname" | "username">): string {
  const nickname = user.nickname.trim();
  const username = user.username.trim();
  if (nickname.length > 0 && nickname !== username) {
    return `${nickname}（${username}）`;
  }
  return nickname.length > 0 ? nickname : username;
}

export function OperationsGrantAdmin() {
  const { state } = useSession();
  if (state.status !== "authenticated" || state.me.role !== "ADMIN" || state.me.status !== "ACTIVE") return null;
  return <Directory key={`${state.me.id}:${getAuthEpoch()}`} />;
}

function Directory() {
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [accounts, setAccounts] = useState<AdminUserDto[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [reloadSeed, setReloadSeed] = useState(0);
  const [query, setQuery] = useState("");
  const [onlyEligible, setOnlyEligible] = useState(false);
  const [selected, setSelected] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const collected: AdminUserDto[] = [];
        const seen = new Set<string>();
        let offset = 0;
        let total = 0;
        for (;;) {
          const page = await listAdminUsers({
            limit: ACCOUNT_PAGE_LIMIT,
            offset,
          });
          total = page.total;
          for (const row of page.items) {
            if (!seen.has(row.id)) {
              seen.add(row.id);
              collected.push(row);
            }
          }
          offset += page.items.length;
          if (
            page.items.length === 0 ||
            offset >= total ||
            collected.length >= ACCOUNT_CAP
          ) {
            break;
          }
        }
        if (!cancelled) {
          setAccounts(collected);
          setTruncated(collected.length < total);
          setPhase("ready");
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause);
          setPhase("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadSeed]);

  const retry = useCallback(() => {
    setPhase("loading");
    setReloadSeed((seed) => seed + 1);
  }, []);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return accounts.filter((account) => {
      const eligible = account.role === "STUDENT" && account.status === "ACTIVE";
      if (onlyEligible && !eligible) {
        return false;
      }
      if (normalized.length === 0) {
        return true;
      }
      const haystack = [
        account.nickname,
        account.username,
        roleLabel(account.role),
        userStatusView(account.status).label,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalized);
    });
  }, [accounts, onlyEligible, query]);

  const visible = filtered.slice(0, RESULT_DISPLAY_CAP);
  const user = accounts.find((item) => item.id === selected) ?? null;

  if (phase === "loading") return <SectionSkeleton />;
  if (phase === "error") return <SectionError error={error} onRetry={retry} />;

  return (
    <section className="section" aria-label="双创运营授权管理">
      <div className="panel form ie-draft-form">
        <label className="field-label" htmlFor="operations-account-search">
          授权对象
        </label>
        <input
          id="operations-account-search"
          className="input"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="输入昵称、学号或用户名搜索"
          autoComplete="off"
        />
        <p className="field-hint">
          仅「正常」状态的学生可被授予；其他账号仍可查询已有授权，以便撤回已停用或身份改变的账号。
          {truncated ? ` 账号较多，已加载前 ${ACCOUNT_CAP} 个，请用搜索缩小范围。` : ""}
        </p>
        <label className="field-hint">
          <input
            type="checkbox"
            checked={onlyEligible}
            onChange={(event) => setOnlyEligible(event.target.checked)}
          />{" "}
          只看可授予账号（正常状态的学生）
        </label>
        {user !== null ? (
          <p className="picker-selected" role="status">
            已选择：{accountDisplayName(user)}
            <span className="picker-selected-meta">
              {" "}
              · {roleLabel(user.role)} / {userStatusView(user.status).label}
            </span>
          </p>
        ) : (
          <p className="field-hint">搜索并选择账号后读取其当前授权。</p>
        )}
        {accounts.length === 0 ? (
          <p className="field-hint">账号目录为空。</p>
        ) : filtered.length === 0 ? (
          <p className="field-hint">没有匹配的账号，请调整搜索关键词或筛选条件。</p>
        ) : (
          <ul className="picker-list" aria-label="账号候选列表">
            {visible.map((account) => {
              const active = account.id === selected;
              const eligible = account.role === "STUDENT" && account.status === "ACTIVE";
              return (
                <li key={account.id}>
                  <button
                    type="button"
                    className="picker-option"
                    aria-pressed={active}
                    onClick={() => setSelected(account.id)}
                  >
                    <span className="picker-option-name">
                      {accountDisplayName(account)}
                    </span>
                    <span className="picker-option-meta">
                      {roleLabel(account.role)} / {userStatusView(account.status).label}
                      {eligible ? " · 可授予" : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {filtered.length > visible.length ? (
          <p className="field-hint">
            共匹配 {filtered.length} 个账号，当前显示前 {visible.length} 个；请用搜索缩小范围。
          </p>
        ) : null}
      </div>
      {user ? <GrantLoader key={user.id} user={user} /> : <p className="field-hint">选择账号后读取其当前授权。</p>}
    </section>
  );
}

function GrantLoader({ user }: { user: AdminUserDto }) {
  const { state, retry } = useSection(() => getOperationsGrant(user.id));
  if (state.status === "loading") return <SectionSkeleton />;
  if (state.status === "error") return <SectionError error={state.error} onRetry={retry} />;
  return <GrantEditor user={user} initial={state.data} />;
}

function GrantEditor({ user, initial }: { user: AdminUserDto; initial: OperationsGrantDto }) {
  const [record, setRecord] = useState(initial);
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<string>();
  const [error, setError] = useState<ReturnType<typeof operationsMutationError> | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState("");
  const active = useRef(false);
  const epoch = useRef(getAuthEpoch());
  const reasonInput = useRef<HTMLInputElement>(null);
  const mutationButton = useRef<HTMLButtonElement>(null);
  const reloadButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  function current() { return active.current && epoch.current === getAuthEpoch(); }

  async function mutate() {
    if (busy || error?.reload || !current()) return;
    setBusy(true); setError(null); setMessage("");
    try {
      const result = await saveOperationsGrant(user.id, { enabled: !record.enabled, version: record.version, reason: reason.trim() });
      if (current()) { setRecord(result); setReason(""); setConfirm(false); setMessage(result.enabled ? "已授予双创运营身份。" : "已撤回双创运营身份。"); }
    } catch (caught) { if (current()) { setError(operationsMutationError(caught)); setConfirm(false); } }
    finally { if (current()) setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || error?.reload) return;
    if (!reason.trim() || Array.from(reason.trim()).length > 500) { setFieldError("请填写操作原因，最多 500 个字符。"); reasonInput.current?.focus(); return; }
    setFieldError(undefined);
    if (record.enabled) setConfirm(true); else void mutate();
  }

  async function reload() {
    if (busy || !current()) return;
    setBusy(true); setMessage("");
    try { const result = await getOperationsGrant(user.id); if (current()) { setRecord(result); setError(null); setMessage("已重新读取授权状态，请核对后再操作。操作原因已保留。"); } }
    catch (caught) { if (current()) setError({ ...operationsMutationError(caught), reload: true }); }
    finally { if (current()) setBusy(false); }
  }

  const eligible = user.role === "STUDENT" && user.status === "ACTIVE";
  return <section className="panel form ie-draft-form" aria-label="当前账号运营授权">
    <h2 className="section-title">{user.nickname}的双创运营身份</h2>
    <p role="status">{record.enabled ? "当前已授权" : "当前未授权"}</p>
    <p className="field-hint">此授权不改变学生身份，不授予教师、管理员或积分调整权限。审核时仍须检查项目授权并回避本人参与项目。</p>
    <form method="post" onSubmit={submit} noValidate>
      <AuthField name="operations-reason" label="操作原因" error={fieldError} hint="必填，最多 500 个字符；会记入审计日志。" inputProps={{ ref: reasonInput, type: "text", value: reason, required: true, disabled: busy, onChange: (event) => { setReason(event.target.value); setFieldError(undefined); } }} />
      {error ? <div className="alert alert-error" role="alert"><p>{error.message}</p>{error.requestId ? <p className="req-id">请求 ID：{error.requestId}</p> : null}</div> : null}
      {!eligible && !record.enabled ? <p className="field-hint">该账号当前不符合授予条件（仅正常状态的学生可被授予）。</p> : null}
      {message ? <p role="status" className="alert alert-success">{message}</p> : null}
      <div className="ie-draft-actions">
        <Button ref={mutationButton} type="submit" variant={record.enabled ? "danger" : "primary"} disabled={busy || error?.reload === true || (!eligible && !record.enabled)} aria-busy={busy}>{record.enabled ? "撤回运营身份" : "授予运营身份"}</Button>
        <Button ref={reloadButton} variant="secondary" disabled={busy} onClick={() => void reload()}>重新读取授权状态</Button>
      </div>
    </form>
    <Dialog open={confirm} onOpenChange={(next) => { if (!busy) setConfirm(next); }}>
      <DialogContent onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (!current()) return;
        const action = mutationButton.current;
        if (action && !action.disabled) action.focus();
        else reloadButton.current?.focus();
      }}>
        <DialogTitle>撤回双创运营身份</DialogTitle>
        <DialogDescription>确认撤回{user.nickname}的双创运营身份？此操作会记录原因。</DialogDescription>
        <DialogFooter>
          <Button variant="danger" disabled={busy} onClick={() => void mutate()}>确认撤回</Button>
          <Button variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>取消</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </section>;
}