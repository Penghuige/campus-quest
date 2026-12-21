"use client";
/**
 * Collaborator management (spec §4.2; brief step 1): grant a Teacher an
 * explicit capability set, update it, or remove the grant — each action
 * is a direct wire call whose outcome renders from the server echo.
 *
 * Primary UX is a teacher directory picker backed by
 * `GET /teacher/collaborator-candidates?q=` (active teachers, max 20,
 * username-ordered): search by name/account, select, choose permissions
 * and grant — no raw UUID typing required. The endpoint returns no full
 * roster and `TeacherTaskResponse` carries no collaborator rows, so the
 * granted list below stays session-local (rows appear from THIS
 * session's PUT echoes) plus an optional advanced ID entry for edge
 * cases (directory unavailable / removing an account not shown).
 *
 * Permission rules are the server's (grant-within-own-set, target must
 * be a Teacher, duplicates are 409 VALIDATION_ERROR): the client sends
 * the checked set and renders the typed envelope, it never pre-judges
 * standing.
 */
import { useEffect, useMemo, useState } from "react";

import { SectionError } from "@/components/ui/sectionStates";

import {
  addCollaborator,
  listCollaboratorCandidates,
  removeCollaborator,
  type CollaboratorCandidateDto,
  type CollaboratorDto,
} from "./teacherApi";
import { COLLABORATOR_PERMISSIONS, permissionLabels } from "./teacherView";
import { Button } from "@/components/ui/button";

const SEARCH_DEBOUNCE_MS = 250;

function candidateDisplayName(candidate: Pick<CollaboratorCandidateDto, "nickname" | "username">): string {
  const nickname = candidate.nickname.trim();
  const username = candidate.username.trim();
  if (nickname.length > 0 && username.length > 0 && nickname !== username) {
    return `${nickname}（${username}）`;
  }
  return nickname.length > 0 ? nickname : username || "未命名教师";
}

export function CollaboratorsPanel({ taskId }: { taskId: string }) {
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<CollaboratorCandidateDto[]>([]);
  const [candidatesPhase, setCandidatesPhase] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [candidatesError, setCandidatesError] = useState<unknown>(null);
  const [candidateSeed, setCandidateSeed] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [selectedName, setSelectedName] = useState("");
  const [manualId, setManualId] = useState("");
  const [permissions, setPermissions] = useState<string[]>(["VIEW_TASK"]);
  const [idError, setIdError] = useState<string | null>(null);
  const [permError, setPermError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  /** Session grants keyed by teacher id (PUT echoes; see the docstring). */
  const [grants, setGrants] = useState<CollaboratorDto[]>([]);
  const [grantNames, setGrantNames] = useState<Record<string, string>>({});

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      setCandidatesPhase("loading");
      setCandidatesError(null);
      listCollaboratorCandidates({ q: query, signal: controller.signal }).then(
        (page) => {
          if (!controller.signal.aborted) {
            setCandidates(page.items);
            setCandidatesPhase("ready");
          }
        },
        (cause: unknown) => {
          if (!controller.signal.aborted) {
            setCandidatesError(cause);
            setCandidatesPhase("error");
          }
        },
      );
    };
    if (query.trim().length === 0) {
      run();
    } else {
      timer = setTimeout(run, SEARCH_DEBOUNCE_MS);
    }
    return () => {
      controller.abort();
      if (timer !== null) {
        clearTimeout(timer);
      }
    };
  }, [query, candidateSeed]);

  const names = useMemo(() => {
    const map: Record<string, string> = { ...grantNames };
    for (const candidate of candidates) {
      map[candidate.id] = candidateDisplayName(candidate);
    }
    return map;
  }, [candidates, grantNames]);

  function togglePermission(code: string) {
    setPermissions((previous) =>
      previous.includes(code)
        ? previous.filter((item) => item !== code)
        : [...previous, code],
    );
    if (permError !== null) {
      setPermError(null);
    }
  }

  function selectCandidate(candidate: CollaboratorCandidateDto) {
    setSelectedId(candidate.id);
    setSelectedName(candidateDisplayName(candidate));
    setIdError(null);
  }

  async function onAdd(targetId: string, displayName: string | undefined, fromPicker: boolean) {
    if (busy) {
      return;
    }
    const trimmed = targetId.trim();
    if (fromPicker) {
      setIdError(trimmed.length > 0 ? null : "请先从教师目录选择协作者");
    } else {
      setIdError(
        uuidShapeOk(trimmed) ? null : "请输入协作者的教师账号 ID（UUID）",
      );
    }
    setPermError(permissions.length > 0 ? null : "权限集合不能为空");
    setError(null);
    if (
      trimmed.length === 0 ||
      (!fromPicker && !uuidShapeOk(trimmed)) ||
      permissions.length === 0
    ) {
      return;
    }
    setBusy(true);
    try {
      const granted = await addCollaborator(taskId, trimmed, permissions);
      setGrants((previous) => [
        ...previous.filter((row) => row.teacher_id !== granted.teacher_id),
        granted,
      ]);
      if (displayName !== undefined && displayName.length > 0) {
        setGrantNames((previous) => ({ ...previous, [granted.teacher_id]: displayName }));
      }
      if (fromPicker) {
        setSelectedId("");
        setSelectedName("");
      } else {
        setManualId("");
      }
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function onRemove(targetId: string) {
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await removeCollaborator(taskId, targetId);
      setGrants((previous) => previous.filter((row) => row.teacher_id !== targetId));
      if (selectedId === targetId) {
        setSelectedId("");
        setSelectedName("");
      }
      if (manualId.trim() === targetId) {
        setManualId("");
      }
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="section" aria-label="协作者管理">
      <div className="section-head">
        <h3 className="section-title">协作者管理</h3>
      </div>
      <p className="field-hint">
        为其他教师授予本任务的明确权限；协作者不能授予超出自身拥有的权限。
        通过教师目录搜索并选择教师，无需手动填写账号 ID。
      </p>

      <div className="field picker">
        <label className="field-label" htmlFor="collaborator-search">
          选择教师
        </label>
        <input
          id="collaborator-search"
          className="input"
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (idError !== null) {
              setIdError(null);
            }
          }}
          placeholder="输入教师昵称或账号搜索"
          autoComplete="off"
          disabled={busy}
        />
        {selectedId.length > 0 || selectedName.length > 0 ? (
          <p className="picker-selected" role="status">
            已选择：{selectedName || names[selectedId] || "教师"}
          </p>
        ) : (
          <p className="field-hint">尚未选择教师</p>
        )}
        {candidatesPhase === "loading" ? (
          <p className="field-hint" role="status">
            教师目录加载中…
          </p>
        ) : candidatesPhase === "error" ? (
          <SectionError
            error={candidatesError}
            onRetry={() => setCandidateSeed((seed) => seed + 1)}
            retryLabel="重新加载教师目录"
          />
        ) : candidates.length === 0 ? (
          <p className="field-hint">
            {query.trim().length > 0
              ? `没有匹配「${query.trim()}」的可选教师，请调整关键词。`
              : "当前没有可选的在职教师账号。"}
          </p>
        ) : (
          <ul className="picker-list" aria-label="教师候选列表">
            {candidates.map((candidate) => {
              const active = candidate.id === selectedId;
              return (
                <li key={candidate.id}>
                  <button
                    type="button"
                    className="picker-option"
                    aria-pressed={active}
                    onClick={() => selectCandidate(candidate)}
                    disabled={busy}
                  >
                    <span className="picker-option-name">
                      {candidateDisplayName(candidate)}
                    </span>
                    {candidate.username && candidate.nickname !== candidate.username ? (
                      <span className="picker-option-meta">
                        账号：{candidate.username}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <fieldset className="field">
        <legend className="field-label">授予权限</legend>
        <div className="perm-checks" role="group" aria-label="授予权限">
          {COLLABORATOR_PERMISSIONS.map((option) => (
            <label key={option.value} className="identity-option" title={option.hint}>
              <input
                type="checkbox"
                checked={permissions.includes(option.value)}
                onChange={() => togglePermission(option.value)}
                disabled={busy}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
        {permError !== null ? <p className="field-error">{permError}</p> : null}
      </fieldset>

      <div className="dialog-actions">
        <Button
          variant="primary"
          onClick={() => void onAdd(selectedId, selectedName, true)}
          disabled={busy}
          aria-busy={busy}
        >
          {busy ? <span className="spinner" aria-hidden="true" /> : null}
          <span>添加 / 更新权限</span>
        </Button>
      </div>
      {idError !== null ? <p className="field-error">{idError}</p> : null}

      <h4 className="report-group-title">本次会话已授予（{grants.length}）</h4>
      {grants.length > 0 ? (
        <ul className="collab-list">
          {grants.map((grant) => (
            <li key={grant.teacher_id} className="collab-row">
              <span className="collab-name">
                {names[grant.teacher_id] ?? "教师"}
              </span>
              <span className="collab-perms">
                {permissionLabels(grant.permissions).join("、")}
              </span>
              <Button
                variant="ghost"
                className="comment-action"
                onClick={() => void onRemove(grant.teacher_id)}
                disabled={busy}
              >
                移除
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="field-hint">
          本次会话尚未授予协作者；从教师目录选择教师并勾选权限后点击「添加 / 更新权限」。
        </p>
      )}

      <details className="collab-advanced">
        <summary>高级：按账号 ID 操作</summary>
        <p className="field-hint">
          仅在教师目录不可用，或需要移除未出现在本次会话列表中的协作者时使用。
        </p>
        <div className="field">
          <label className="field-label" htmlFor="collaborator-id">
            教师账号 ID（UUID）
          </label>
          <input
            id="collaborator-id"
            className="input mono"
            value={manualId}
            onChange={(event) => {
              setManualId(event.target.value);
              if (idError !== null) {
                setIdError(null);
              }
            }}
            placeholder="00000000-0000-0000-0000-000000000000"
            disabled={busy}
          />
        </div>
        <div className="dialog-actions">
          <Button
            variant="secondary"
            onClick={() => void onAdd(manualId.trim(), undefined, false)}
            disabled={busy}
          >
            按 ID 添加 / 更新权限
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              const trimmed = manualId.trim();
              setIdError(
                uuidShapeOk(trimmed) ? null : "请输入要移除的教师账号 ID（UUID）",
              );
              if (uuidShapeOk(trimmed)) {
                void onRemove(trimmed);
              }
            }}
            disabled={busy}
          >
            按 ID 移除权限
          </Button>
        </div>
      </details>

      {error !== null ? <SectionError error={error} /> : null}
    </section>
  );
}

/** Shape-only check (8-4-4-4-12 hex): existence/role is the server's verdict. */
function uuidShapeOk(value: string): boolean {
  return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
    value,
  );
}