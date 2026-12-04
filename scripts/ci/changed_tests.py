#!/usr/bin/env python3
"""초안 PR 의 백엔드 「바뀐 부분 시험」(#484). pr-check 의 backend 잡이 쓴다.

    git diff --name-only --no-renames -z base...HEAD | python3 scripts/ci/changed_tests.py

바뀐 `backend/tests/test_*.py` 와, 바뀐 `backend/**/<이름>.py` 에 이름이 맞는 `tests/test_<이름>.py`·
`tests/test_<이름>_*.py` 를 backend 기준 경로로 한 줄씩 낸다. 지워진 파일은 빼고, 없으면 아무것도 안 낸다.
놓친 것은 ready_for_review 의 전체 시험이 잡는다.
"""
import sys
from pathlib import Path, PurePosixPath


def select(changed, tests):
    """changed: 저장소 기준 경로, tests: tests/ 안의 파일 이름."""
    picked = set()
    for path in map(PurePosixPath, changed):
        if path.parts[:1] != ("backend",) or path.suffix != ".py" or path.stem == "__init__":
            continue
        if path.parts[:2] == ("backend", "tests"):
            picked.update(t for t in tests if t == path.name and t.startswith("test_"))
        else:
            stem = f"test_{path.stem.lstrip('_')}"
            picked.update(t for t in tests if t == f"{stem}.py" or t.startswith(f"{stem}_"))
    return [f"tests/{name}" for name in sorted(picked)]


if __name__ == "__main__":
    changed = [p for p in sys.stdin.buffer.read().decode("utf-8", "surrogateescape").split("\0") if p]
    tests_dir = Path(__file__).resolve().parents[2] / "backend" / "tests"
    print("\n".join(select(changed, [p.name for p in tests_dir.glob("*.py")])))
