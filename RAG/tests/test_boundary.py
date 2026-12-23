"""Chặn import ngược: package retrieval phải bê được sang project khác.

Đây là test bảo vệ luật ở docs/retrieval-engine-boundary.md §5, không phải test
TDD của một hành vi mới — nó canh một ràng buộc kiến trúc đã có.
"""

import re
from pathlib import Path

RETRIEVAL = Path(__file__).resolve().parent.parent / "src" / "retrieval"

FORBIDDEN = ("src.api", "src.auth", "src.storage", "src.history", "src.config")

IMPORT = re.compile(r"^\s*(?:from|import)\s+([\w.]+)", re.MULTILINE)


def test_khong_import_tang_app():
    violations = []

    for path in sorted(RETRIEVAL.rglob("*.py")):
        for module in IMPORT.findall(path.read_text(encoding="utf-8")):
            if any(module == bad or module.startswith(bad + ".") for bad in FORBIDDEN):
                violations.append(f"{path.name}: {module}")

    assert not violations, "retrieval/ import ngược tầng app: " + ", ".join(violations)
