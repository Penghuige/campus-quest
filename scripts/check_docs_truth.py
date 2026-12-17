#!/usr/bin/env python3
"""Docs truth guard: keep the current contract documents single-sourced.

Checks (stdlib only — runs before uv sync and in the pre-push fast lane):
1. Reference integrity: every ``docs/...`` path referenced from README.md,
   AGENTS.md and docs/**/*.md exists in the tree (URLs are ignored).
2. Spec index completeness and status: every docs/superpowers/specs/*.md
   (except README.md) is registered in docs/superpowers/specs/README.md
   with a known status, has a status line, and carries no stale
   "DRAFT — awaiting owner review" header.
3. QA sheet coherence: a row cannot say status=新提交 while its fix column
   already records 已修复 (or status=已修复 with an empty fix column).
4. Make targets: every ``make <target>`` named in README.md or AGENTS.md
   exists as a target in the Makefile.
"""

from __future__ import annotations

import csv
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPECS_DIR = ROOT / "docs" / "superpowers" / "specs"
SPEC_INDEX = SPECS_DIR / "README.md"
DOC_REF_RE = re.compile(r"docs/[A-Za-z0-9_./-]+\.(?:md|csv|json|png)(?![A-Za-z0-9])")
MAKE_CMD_RE = re.compile(r"`make\s+([A-Za-z0-9_-]+)`")
MAKE_LINE_RE = re.compile(r"(?m)^\s*make\s+([A-Za-z0-9_-]+)")
TARGET_RE = re.compile(r"^([A-Za-z0-9][A-Za-z0-9_.-]*):(?!=)")
ALLOWED_SPEC_STATUS = {
    "Implemented",
    "Active",
    "Merged",
    "Approved",
    "Superseded",
    "Proposal",
}


def doc_files() -> list[Path]:
    files = [ROOT / "README.md", ROOT / "AGENTS.md"]
    files.extend(sorted((ROOT / "docs").rglob("*.md")))
    return [p for p in files if p.exists()]


def check_doc_refs() -> list[str]:
    errors: list[str] = []
    counted = 0
    for path in doc_files():
        text = path.read_text(encoding="utf-8")
        for match in DOC_REF_RE.finditer(text):
            start = match.start()
            # Ignore URLs (e.g. https://github.com/.../docs/guide.md).
            if start > 0 and text[start - 1] in "/:":
                continue
            ref = match.group(0).rstrip(".")
            counted += 1
            if not (ROOT / ref).exists():
                line_no = text.count("\n", 0, start) + 1
                errors.append(
                    f"{path.relative_to(ROOT)}:{line_no}: missing referenced path `{ref}`"
                )
    if counted == 0:
        errors.append("docs reference scan found zero references — scanner bug?")
    return errors


def check_spec_index() -> list[str]:
    errors: list[str] = []
    index_text = SPEC_INDEX.read_text(encoding="utf-8") if SPEC_INDEX.exists() else ""
    if not index_text:
        errors.append("docs/superpowers/specs/README.md is missing or empty")
    rows: dict[str, str] = {}
    for line in index_text.splitlines():
        match = re.match(r"\|\s*`([^`]+\.md)`\s*\|\s*([^|]+?)\s*\|", line)
        if match:
            rows[match.group(1)] = match.group(2).strip()

    for file_name, status in rows.items():
        if not (SPECS_DIR / file_name).exists():
            errors.append(f"spec index lists missing file `{file_name}`")
        first_word = status.split()[0] if status else ""
        if first_word not in ALLOWED_SPEC_STATUS:
            errors.append(
                f"spec index row `{file_name}` has unknown status `{status}` "
                f"(allowed: {sorted(ALLOWED_SPEC_STATUS)})"
            )

    specs = sorted(p for p in SPECS_DIR.glob("*.md") if p.name != "README.md")
    for spec in specs:
        if spec.name not in rows:
            errors.append(
                f"spec `{spec.name}` is not registered in docs/superpowers/specs/README.md"
            )
        header = "\n".join(spec.read_text(encoding="utf-8").splitlines()[:20])
        if re.search(r"DRAFT\s*[—–-]\s*awaiting", header, re.IGNORECASE):
            errors.append(f"spec `{spec.name}` still carries a stale DRAFT header")
        if not re.search(r"(状态|Status)[^\n]{0,12}[:：]", header):
            errors.append(f"spec `{spec.name}` has no status line in its header")
    return errors


def check_qa_csv() -> list[str]:
    errors: list[str] = []
    for path in sorted((ROOT / "docs" / "qa").glob("*.csv")):
        with path.open(encoding="utf-8-sig", newline="") as handle:
            for line_no, row in enumerate(csv.DictReader(handle), start=2):
                status = (row.get("状态") or "").strip()
                fix = (row.get("修复情况") or "").strip()
                if "新提交" in status and "已修复" in fix:
                    errors.append(
                        f"{path.relative_to(ROOT)} row {line_no}: "
                        "status=新提交 contradicts 修复情况=已修复"
                    )
                if "已修复" in status and not fix:
                    errors.append(
                        f"{path.relative_to(ROOT)} row {line_no}: "
                        "status=已修复 has an empty 修复情况"
                    )
    return errors


def check_make_targets() -> list[str]:
    errors: list[str] = []
    makefile = (ROOT / "Makefile").read_text(encoding="utf-8")
    targets = {
        match.group(1)
        for line in makefile.splitlines()
        if (match := TARGET_RE.match(line))
    }
    for doc in (ROOT / "README.md", ROOT / "AGENTS.md"):
        text = doc.read_text(encoding="utf-8")
        matches = list(MAKE_CMD_RE.finditer(text)) + list(MAKE_LINE_RE.finditer(text))
        for match in matches:
            target = match.group(1)
            if target not in targets:
                line_no = text.count("\n", 0, match.start()) + 1
                errors.append(
                    f"{doc.relative_to(ROOT)}:{line_no}: `make {target}` "
                    "is not a target in the Makefile"
                )
    return errors


def main() -> int:
    checks = [
        ("doc references", check_doc_refs),
        ("spec index/status", check_spec_index),
        ("QA CSV coherence", check_qa_csv),
        ("README/AGENTS make targets", check_make_targets),
    ]
    failed = False
    for name, check in checks:
        errors = check()
        if errors:
            failed = True
            print(f"docs-check: {name} FAILED", file=sys.stderr)
            for error in errors:
                print(f"  - {error}", file=sys.stderr)
        else:
            print(f"docs-check: {name} OK")
    if failed:
        return 1
    print("docs-check: OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())