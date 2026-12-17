#!/usr/bin/env bash
# Worktree / merged-branch hygiene helper.
#
# Usage:
#   bash scripts/worktree-hygiene.sh            # dry-run (default)
#   bash scripts/worktree-hygiene.sh --apply    # remove listed worktrees and delete listed local branches
#
# Safety rules:
# - never touches the main worktree, the current worktree, or the branches
#   main / ci-pipeline-hardening (archive line);
# - skips worktrees with modified or untracked files;
# - skips worktrees carrying ignored files outside standard build/cache
#   directories (e.g. backend/loadtest/runs evidence);
# - only considers worktrees whose HEAD is already an ancestor of origin/main;
# - remote branches are only reported here, never deleted by this script.
set -uo pipefail

APPLY=0
case "${1:-}" in
  --apply) APPLY=1 ;;
  ""|--dry-run) ;;
  -h|--help) sed -n '1,16p' "$0"; exit 0 ;;
  *) echo "unknown argument: $1" >&2; exit 2 ;;
esac

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1
CURRENT="$(git rev-parse --show-toplevel)"
CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo HEAD)"

if ! git rev-parse --verify --quiet origin/main >/dev/null; then
  echo "origin/main not found; fetch it before running hygiene." >&2
  exit 1
fi

protected_branch() {
  case "$1" in
    main|ci-pipeline-hardening) return 0 ;;
    *) return 1 ;;
  esac
}

ignored_is_safe() {
  local p="${1#!! }"
  case "$p" in
    node_modules|node_modules/*|frontend/node_modules|frontend/node_modules/*|\
    .venv|.venv/*|backend/.venv|backend/.venv/*|\
    __pycache__|__pycache__/*|*/__pycache__|*/__pycache__/*|\
    .pytest_cache|.pytest_cache/*|.mypy_cache|.mypy_cache/*|.ruff_cache|.ruff_cache/*|\
    .hypothesis|.hypothesis/*|.import_linter_cache|.import_linter_cache/*|\
    frontend/.next|frontend/.next/*|frontend/tsconfig.tsbuildinfo|\
    build|build/*|reports|reports/*|test-results|test-results/*|\
    playwright-report|playwright-report/*|blob-report|blob-report/*|\
    .coverage|.coverage.*|backend/.coverage|backend/.coverage.*|\
    .claude/worktrees|.claude/worktrees/*)
      return 0 ;;
    *) return 1 ;;
  esac
}

wt_paths=(); wt_branches=(); wt_detached=()
cur_path=""; cur_branch=""; cur_detached=0
flush_wt() {
  [ -n "$cur_path" ] || return 0
  wt_paths+=("$cur_path"); wt_branches+=("$cur_branch"); wt_detached+=("$cur_detached")
  cur_path=""; cur_branch=""; cur_detached=0
}
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    worktree\ *) flush_wt; cur_path="${line#worktree }" ;;
    branch\ refs/heads/*) cur_branch="${line#branch refs/heads/}" ;;
    detached) cur_detached=1 ;;
    "") flush_wt ;;
  esac
done < <(git worktree list --porcelain)
flush_wt

removable_paths=(); removable_branches=()
echo "=== Worktree review (origin/main=$(git rev-parse --short origin/main)) ==="
for i in "${!wt_paths[@]}"; do
  path="${wt_paths[$i]}"; branch="${wt_branches[$i]}"; detached="${wt_detached[$i]}"
  if [ "$i" -eq 0 ]; then
    echo "KEEP   (main worktree) $path"
    continue
  fi
  if [ "$path" = "$CURRENT" ]; then
    echo "KEEP   (current)       $path"
    continue
  fi
  if [ -n "$branch" ] && protected_branch "$branch"; then
    echo "KEEP   (protected branch $branch) $path"
    continue
  fi
  if [ -n "$(git -C "$path" status --porcelain 2>/dev/null)" ]; then
    echo "KEEP   (dirty)         $path"
    continue
  fi
  unusual="$(git -C "$path" status --porcelain --ignored=matching 2>/dev/null \
    | awk '/^!! /{print}' \
    | while IFS= read -r entry; do ignored_is_safe "$entry" || echo "$entry"; done \
    | head -3)"
  if [ -n "$unusual" ]; then
    echo "KEEP   (ignored data)  $path"
    printf '%s\n' "$unusual" | sed 's/^/         /'
    continue
  fi
  head="$(git -C "$path" rev-parse HEAD 2>/dev/null || true)"
  if [ -z "$head" ] || ! git merge-base --is-ancestor "$head" origin/main 2>/dev/null; then
    echo "KEEP   (unmerged)      $path${branch:+ [$branch]}"
    continue
  fi
  kind=""
  if [ "$detached" -eq 1 ]; then kind="detached"; else kind="${branch:-?}"; fi
  echo "REMOVE (merged clean)  $path [$kind]"
  removable_paths+=("$path")
  if [ -n "$branch" ] && ! protected_branch "$branch"; then
    removable_branches+=("$branch")
  fi
done

checked_out="$(git worktree list --porcelain | awk '/^branch refs\/heads\//{sub("branch refs/heads/",""); print}')"
while IFS= read -r b; do
  [ -z "$b" ] && continue
  protected_branch "$b" && continue
  [ "$b" = "$CURRENT_BRANCH" ] && continue
  if printf '%s\n' "$checked_out" | grep -qxF "$b"; then continue; fi
  removable_branches+=("$b")
done < <(git for-each-ref --merged origin/main --format='%(refname:short)' refs/heads)

if [ "${#removable_branches[@]}" -gt 0 ]; then
  mapfile -t removable_branches < <(printf '%s\n' "${removable_branches[@]}" | awk 'NF && !seen[$0]++')
  echo
  echo "=== Merged local branches eligible for deletion ==="
  printf '  %s\n' "${removable_branches[@]}"
fi

remote_merged="$(git for-each-ref --merged origin/main --format='%(refname:short)' refs/remotes/origin \
  | sed 's#^origin/##' | grep -vxE 'HEAD|main|origin' | wc -l | tr -d ' ')"
echo
echo "Remote merged branches (advisory only, not deleted): $remote_merged"

if [ "${#removable_paths[@]}" -eq 0 ] && [ "${#removable_branches[@]}" -eq 0 ]; then
  echo "Nothing to clean."
  exit 0
fi

if [ "$APPLY" -ne 1 ]; then
  echo
  echo "Dry-run only. Re-run with --apply (or: make worktree-prune APPLY=1) to remove the items above."
  exit 0
fi

echo
echo "=== Applying cleanup ==="
for path in "${removable_paths[@]}"; do
  if git worktree remove "$path"; then
    echo "removed worktree $path"
  else
    echo "WARN: could not remove worktree $path" >&2
  fi
done
git worktree prune
for b in "${removable_branches[@]}"; do
  if git branch -D "$b" >/dev/null 2>&1; then
    echo "deleted branch $b"
  else
    echo "WARN: could not delete branch $b (maybe checked out elsewhere)" >&2
  fi
done