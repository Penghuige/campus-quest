# backend/tests/unit/scripts/test_check_docs_truth.py
"""Unit tests for the docs truth guard (``scripts/check_docs_truth.py``).

The guard runs in the pre-push lane and CI; these tests pin its four
independent checks against synthetic trees so a regression in one check
cannot be masked by the real repository's current state.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from typing import Any

import pytest

_SCRIPT = Path(__file__).resolve().parents[4] / "scripts" / "check_docs_truth.py"


def _load_checker() -> Any:
    spec = importlib.util.spec_from_file_location(
        "check_docs_truth_under_test", _SCRIPT
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def tree(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[Any, Path]:
    module = _load_checker()
    docs = tmp_path / "docs"
    specs = docs / "superpowers" / "specs"
    specs.mkdir(parents=True)
    (docs / "qa").mkdir(parents=True)
    (tmp_path / "README.md").write_text("# Demo\n\n`make ok`\n", encoding="utf-8")
    (tmp_path / "AGENTS.md").write_text("# Agents\n", encoding="utf-8")
    (tmp_path / "Makefile").write_text("ok:\n\techo ok\n", encoding="utf-8")
    (docs / "guide.md").write_text("see `docs/other.md`\n", encoding="utf-8")
    (docs / "other.md").write_text("# Other\n", encoding="utf-8")
    (specs / "2026-01-01-demo.md").write_text(
        "# Demo\n\n> 状态：Implemented\n", encoding="utf-8"
    )
    index = specs / "README.md"
    index.write_text(
        "| 文件 | 状态 | 说明 |\n|---|---|---|\n"
        "| `2026-01-01-demo.md` | Implemented | demo |\n",
        encoding="utf-8",
    )
    (docs / "qa" / "sheet.csv").write_text(
        "缺陷编号,状态,修复情况\n1,已修复,已修复\n", encoding="utf-8"
    )
    monkeypatch.setattr(module, "ROOT", tmp_path)
    monkeypatch.setattr(module, "SPECS_DIR", specs)
    monkeypatch.setattr(module, "SPEC_INDEX", index)
    return module, tmp_path


def test_valid_tree_passes_all_checks(tree: tuple[Any, Path]) -> None:
    module, _ = tree
    assert module.check_doc_refs() == []
    assert module.check_spec_index() == []
    assert module.check_qa_csv() == []
    assert module.check_make_targets() == []


def test_missing_doc_reference_fails_but_urls_are_ignored(
    tree: tuple[Any, Path],
) -> None:
    module, root = tree
    guide = root / "docs" / "guide.md"
    guide.write_text(
        "see `docs/missing.md` and https://example.com/docs/remote.md\n",
        encoding="utf-8",
    )
    errors = module.check_doc_refs()
    assert len(errors) == 1
    assert "missing.md" in errors[0]


def test_stale_draft_and_unindexed_spec_fail(tree: tuple[Any, Path]) -> None:
    module, root = tree
    specs = root / "docs" / "superpowers" / "specs"
    (specs / "2026-01-02-new.md").write_text(
        "# New\n\n> Status: DRAFT — awaiting owner review\n", encoding="utf-8"
    )
    errors = module.check_spec_index()
    assert any(
        "2026-01-02-new.md" in error and "registered" in error for error in errors
    )
    assert any("stale DRAFT" in error for error in errors)


def test_qa_csv_status_fix_contradiction_fails(tree: tuple[Any, Path]) -> None:
    module, root = tree
    (root / "docs" / "qa" / "sheet.csv").write_text(
        "缺陷编号,状态,修复情况\n1,新提交,已修复\n2,已修复,\n",
        encoding="utf-8",
    )
    errors = module.check_qa_csv()
    assert len(errors) == 2
    assert all("sheet.csv" in error for error in errors)


def test_missing_make_target_in_readme_fails(tree: tuple[Any, Path]) -> None:
    module, root = tree
    (root / "README.md").write_text("# Demo\n\n`make nope`\n", encoding="utf-8")
    errors = module.check_make_targets()
    assert len(errors) == 1
    assert "make nope" in errors[0]
