# backend/tests/unit/scripts/test_worktree_hygiene.py
"""Safety tests for ``scripts/worktree-hygiene.sh`` in a temp git repo."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path


def _git(*args: str, cwd: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", *args],
        cwd=cwd,
        capture_output=True,
        text=True,
        check=True,
    )


def test_dry_run_apply_keeps_dirty_unmerged_and_ignored_evidence(
    tmp_path: Path,
) -> None:
    origin = tmp_path / "origin.git"
    repo = tmp_path / "repo"
    _git("init", "-q", "--bare", str(origin), cwd=tmp_path)
    _git("init", "-q", "-b", "main", str(repo), cwd=tmp_path)
    _git("config", "user.email", "test@example.com", cwd=repo)
    _git("config", "user.name", "test", cwd=repo)
    (repo / ".gitignore").write_text("backend/loadtest/runs/\n", encoding="utf-8")
    (repo / "f.txt").write_text("base\n", encoding="utf-8")
    _git("add", ".gitignore", "f.txt", cwd=repo)
    _git("commit", "-qm", "base", cwd=repo)
    _git("remote", "add", "origin", str(origin), cwd=repo)
    _git("push", "-q", "origin", "main", cwd=repo)
    _git("fetch", "-q", "origin", cwd=repo)

    script = repo / "scripts" / "worktree-hygiene.sh"
    script.parent.mkdir(parents=True)
    shutil.copy(
        Path(__file__).resolve().parents[4] / "scripts" / "worktree-hygiene.sh", script
    )

    clean = tmp_path / "clean"
    dirty = tmp_path / "dirty"
    unmerged = tmp_path / "unmerged"
    evidence = tmp_path / "evidence"
    _git("worktree", "add", "-q", str(clean), "-b", "merged-clean", cwd=repo)
    _git("worktree", "add", "-q", str(dirty), "-b", "merged-dirty", cwd=repo)
    _git("worktree", "add", "-q", str(unmerged), "-b", "unmerged-work", cwd=repo)
    _git("worktree", "add", "-q", str(evidence), "-b", "merged-evidence", cwd=repo)

    (clean / "x.txt").write_text("clean\n", encoding="utf-8")
    _git("add", "x.txt", cwd=clean)
    _git("commit", "-qm", "clean work", cwd=clean)
    _git("push", "-q", "origin", "merged-clean", cwd=repo)
    _git("push", "-q", "origin", "merged-clean:main", cwd=repo)
    _git("fetch", "-q", "origin", cwd=repo)

    (dirty / "f.txt").write_text("dirty\n", encoding="utf-8")
    (unmerged / "u.txt").write_text("unmerged\n", encoding="utf-8")
    _git("add", "u.txt", cwd=unmerged)
    _git("commit", "-qm", "unmerged work", cwd=unmerged)
    evidence_runs = evidence / "backend" / "loadtest" / "runs"
    evidence_runs.mkdir(parents=True)
    (evidence_runs / "out.log").write_text("evidence\n", encoding="utf-8")

    dry = subprocess.run(
        ["bash", str(script)], cwd=repo, capture_output=True, text=True, check=True
    )
    assert "REMOVE (merged clean)" in dry.stdout
    assert "KEEP   (dirty)" in dry.stdout
    assert "KEEP   (unmerged)" in dry.stdout
    assert "KEEP   (ignored data)" in dry.stdout
    assert clean.exists()
    assert dry.stdout.index("Dry-run only") > 0

    applied = subprocess.run(
        ["bash", str(script), "--apply"],
        cwd=repo,
        capture_output=True,
        text=True,
        check=True,
    )
    assert "removed worktree" in applied.stdout
    assert "deleted branch merged-clean" in applied.stdout
    assert not clean.exists()
    assert dirty.exists()
    assert unmerged.exists()
    assert evidence.exists()
    branches = _git("branch", "--format=%(refname:short)", cwd=repo).stdout.split()
    assert "merged-clean" not in branches
    assert "merged-dirty" in branches
    assert "unmerged-work" in branches
    # remote branches are advisory only — never deleted by this script
    remote = _git("ls-remote", "--heads", str(origin), "merged-clean", cwd=repo).stdout
    assert remote.strip() != ""
