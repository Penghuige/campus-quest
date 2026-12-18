# backend/tests/unit/scripts/test_check_test_markers.py
"""Unit tests for the integration/e2e marker guard."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from typing import Any

_SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "check_test_markers.py"


def _load_checker() -> Any:
    spec = importlib.util.spec_from_file_location(
        "check_test_markers_under_test", _SCRIPT
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def _write(root: Path, rel: str, body: str) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(body, encoding="utf-8")


def test_module_pytestmark_covers_all_tests(tmp_path: Path) -> None:
    module = _load_checker()
    _write(
        tmp_path,
        "test_integration.py",
        "import pytest\n\npytestmark = [pytest.mark.integration, pytest.mark.anyio]\n\n"
        "def test_one():\n    pass\n\nasync def test_two():\n    pass\n",
    )
    assert module.check_tree(tmp_path, "integration") == (1, [])


def test_per_test_and_class_decorators_pass(tmp_path: Path) -> None:
    module = _load_checker()
    _write(
        tmp_path,
        "test_decorated.py",
        "import pytest\n\n"
        "@pytest.mark.integration\ndef test_top():\n    pass\n\n"
        "@pytest.mark.integration\nclass TestGroup:\n"
        "    def test_method(self):\n        pass\n",
    )
    assert module.check_tree(tmp_path, "integration") == (1, [])


def test_unmarked_function_method_and_wrong_marker_fail(tmp_path: Path) -> None:
    module = _load_checker()
    _write(
        tmp_path,
        "test_missing.py",
        "import pytest\n\n"
        "def test_bare():\n    pass\n\n"
        "@pytest.mark.e2e\ndef test_wrong_marker():\n    pass\n\n"
        "class TestGroup:\n"
        "    def test_bare_method(self):\n        pass\n",
    )
    count, violations = module.check_tree(tmp_path, "integration")
    assert count == 1
    assert len(violations) == 3
    assert any("test_bare" in v for v in violations)
    assert any("test_wrong_marker" in v for v in violations)
    assert any("TestGroup.test_bare_method" in v for v in violations)


def test_repository_marker_gated_trees_are_clean() -> None:
    module = _load_checker()
    for rel, marker in module.MARKED_DIRS:
        count, violations = module.check_tree(module._BACKEND_ROOT / rel, marker)
        assert count > 0, f"no test files found under {rel}"
        assert violations == [], f"unmarked {marker} tests: {violations}"
