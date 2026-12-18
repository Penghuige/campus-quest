# backend/scripts/check_test_markers.py
"""Guard: every integration/e2e test function carries its directory marker.

The Makefile and CI select integration tests with ``pytest tests/integration
-m integration`` and e2e tests with the ``e2e`` marker. A ``test_*`` function
without that marker (module-level ``pytestmark``, its own decorator, or its
class's decorator) is silently deselected — the suite reports green while
never running it. This guard scans the AST and fails on any unmarked test.

Usage: uv run python scripts/check_test_markers.py [root ...]
"""

from __future__ import annotations

import ast
import sys
from pathlib import Path

_BACKEND_ROOT = Path(__file__).resolve().parent.parent

# directory -> required marker name
MARKED_DIRS: tuple[tuple[str, str], ...] = (
    ("tests/integration", "integration"),
    ("tests/e2e", "e2e"),
)


def _contains_mark(node: ast.AST, marker: str) -> bool:
    return any(
        isinstance(sub, ast.Attribute) and sub.attr == marker for sub in ast.walk(node)
    )


def _decorated_with(
    node: ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef, marker: str
) -> bool:
    return any(_contains_mark(dec, marker) for dec in node.decorator_list)


def _module_marked(tree: ast.Module, marker: str) -> bool:
    for node in tree.body:
        if isinstance(node, ast.Assign):
            targets, value = node.targets, node.value
        elif isinstance(node, ast.AnnAssign) and node.value is not None:
            targets, value = [node.target], node.value
        else:
            continue
        if any(
            isinstance(t, ast.Name) and t.id == "pytestmark" for t in targets
        ) and _contains_mark(value, marker):
            return True
    return False


def check_file(path: Path, marker: str) -> list[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    module_marked = _module_marked(tree, marker)
    violations: list[str] = []
    for node in tree.body:
        if (
            isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
            and node.name.startswith("test_")
            and not module_marked
            and not _decorated_with(node, marker)
        ):
            violations.append(
                f"{path}:{node.lineno}: test `{node.name}` lacks pytest.mark.{marker}"
            )
        elif isinstance(node, ast.ClassDef) and node.name.startswith("Test"):
            class_marked = module_marked or _decorated_with(node, marker)
            for child in node.body:
                if (
                    isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef))
                    and child.name.startswith("test_")
                    and not class_marked
                    and not _decorated_with(child, marker)
                ):
                    violations.append(
                        f"{path}:{child.lineno}: test "
                        f"`{node.name}.{child.name}` lacks "
                        f"pytest.mark.{marker}"
                    )
    return violations


def check_tree(root: Path, marker: str) -> tuple[int, list[str]]:
    files = sorted(root.rglob("test_*.py"))
    violations: list[str] = []
    for path in files:
        violations.extend(check_file(path, marker))
    return len(files), violations


def main(argv: list[str]) -> int:
    roots: list[tuple[Path, str]]
    if len(argv) > 1:
        # Explicit root override (tests): infer the marker from the path name.
        roots = [
            (Path(arg), "integration" if "integration" in arg else "e2e")
            for arg in argv[1:]
        ]
    else:
        roots = [(_BACKEND_ROOT / rel, marker) for rel, marker in MARKED_DIRS]
    total_files = 0
    violations: list[str] = []
    for root, marker in roots:
        if not root.exists():
            print(f"test directory not found: {root}", file=sys.stderr)
            return 2
        count, found = check_tree(root, marker)
        total_files += count
        violations.extend(found)
    for violation in violations:
        print(violation)
    print(
        f"checked {total_files} marker-gated test file(s): "
        + ("OK" if not violations else f"{len(violations)} unmarked test(s)")
    )
    return 1 if violations else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
