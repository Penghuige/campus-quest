"use client";
/**
 * Searchable teacher directory picker (admin reward-review grants).
 *
 * The admin user directory has no server-side search query, so the
 * hook loads the TEACHER-role pages in 50-row steps up to a safe cap and
 * the picker filters the loaded rows client-side by nickname/username.
 * Readable names are the primary key — operators never have to copy a
 * raw UUID by hand.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { SectionError, SectionSkeleton } from "@/components/ui/sectionStates";
import { listAdminUsers, type AdminUserDto } from "@/lib/api/admin";
import { roleLabel, userStatusView } from "@/lib/userLabels";

const PAGE_LIMIT = 50;
/** Safe cap: enough for a realistic teacher roster without unbounded loops. */
const TEACHER_CAP = 500;

export type TeacherDirectoryState =
  | { phase: "loading" }
  | { phase: "ready"; teachers: AdminUserDto[]; truncated: boolean }
  | { phase: "error"; error: unknown };

export function useAdminTeachers(): {
  state: TeacherDirectoryState;
  retry: () => void;
} {
  const [seed, setSeed] = useState(0);
  const [state, setState] = useState<TeacherDirectoryState>({ phase: "loading" });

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
            role: "TEACHER",
            limit: PAGE_LIMIT,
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
            collected.length >= TEACHER_CAP
          ) {
            break;
          }
        }
        if (!cancelled) {
          setState({
            phase: "ready",
            teachers: collected,
            truncated: collected.length < total,
          });
        }
      } catch (cause) {
        if (!cancelled) {
          setState({ phase: "error", error: cause });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [seed]);

  const retry = useCallback(() => {
    setState({ phase: "loading" });
    setSeed((value) => value + 1);
  }, []);
  return { state, retry };
}

export function teacherDisplayName(
  teacher: Pick<AdminUserDto, "nickname" | "username">,
): string {
  const nickname = teacher.nickname.trim();
  const username = teacher.username.trim();
  if (nickname.length > 0 && nickname !== username) {
    return `${nickname}（${username}）`;
  }
  return nickname.length > 0 ? nickname : username;
}

export function TeacherPicker({
  id,
  label,
  teachers,
  value,
  onChange,
  disabled = false,
  hint,
}: {
  id: string;
  label: string;
  teachers: readonly AdminUserDto[];
  value: string;
  onChange: (teacherId: string) => void;
  disabled?: boolean;
  hint?: string;
}) {
  const [query, setQuery] = useState("");
  const selected = teachers.find((teacher) => teacher.id === value) ?? null;

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (normalized.length === 0) {
      return teachers;
    }
    return teachers.filter((teacher) => {
      const haystack = `${teacher.nickname} ${teacher.username}`.toLowerCase();
      return haystack.includes(normalized);
    });
  }, [query, teachers]);

  return (
    <div className="picker">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="输入昵称或账号搜索"
        disabled={disabled}
        autoComplete="off"
      />
      {hint !== undefined ? <p className="field-hint">{hint}</p> : null}
      {selected !== null ? (
        <p className="picker-selected" role="status">
          已选择：{teacherDisplayName(selected)}
          <span className="picker-selected-meta">
            {" "}
            · {roleLabel(selected.role)} / {userStatusView(selected.status).label}
          </span>
        </p>
      ) : (
        <p className="field-hint">尚未选择教师</p>
      )}
      {teachers.length === 0 ? (
        <p className="field-hint">没有可选择的教师账号。</p>
      ) : filtered.length === 0 ? (
        <p className="field-hint">没有匹配「{query.trim()}」的教师，请调整关键词。</p>
      ) : (
        <ul className="picker-list" aria-label={`${label}候选列表`}>
          {filtered.map((teacher) => {
            const active = teacher.id === value;
            return (
              <li key={teacher.id}>
                <button
                  type="button"
                  className="picker-option"
                  aria-pressed={active}
                  onClick={() => onChange(teacher.id)}
                  disabled={disabled}
                >
                  <span className="picker-option-name">
                    {teacherDisplayName(teacher)}
                  </span>
                  <span className="picker-option-meta">
                    {roleLabel(teacher.role)} / {userStatusView(teacher.status).label}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Shared loading/error shell for directory-backed pickers. */
export function TeacherDirectoryStatus({
  state,
  retry,
  children,
}: {
  state: TeacherDirectoryState;
  retry: () => void;
  children: (
    teachers: AdminUserDto[],
    truncated: boolean,
  ) => ReactNode;
}) {
  if (state.phase === "loading") {
    return <SectionSkeleton lines={3} />;
  }
  if (state.phase === "error") {
    return <SectionError error={state.error} onRetry={retry} retryLabel="重新加载教师列表" />;
  }
  return <>{children(state.teachers, state.truncated)}</>;
}