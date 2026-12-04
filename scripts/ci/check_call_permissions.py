#!/usr/bin/env python3
"""부르는 잡의 permissions 가 불리는 워크플로 잡들의 요구를 다 덮는지 본다(#502).

  python3 scripts/ci/check_call_permissions.py [저장소 루트]

불리는 잡의 권한이 부르는 쪽 상한을 넘으면 GitHub 이 워크플로를 시작하지 않는다(startup_failure).
if 로 건너뛰는 잡도 마찬가지다. PR run 은 부르는 쪽(push)을 거치지 않아 병합 전에 드러나지 않으므로 여기서 막는다.
표준 라이브러리만 쓴다: permissions 는 블록 꼴과 `{}` 만 읽고, 다른 꼴이면 실패한다.
"""
import re
import sys
from pathlib import Path

from check_timeouts import jobs_of

LEVEL = {"none": 0, "read": 1, "write": 2}


def permissions_in(lines, indent):
    """들여쓰기 indent 칸의 permissions {범위: 수준}. 없으면 None."""
    pad = " " * indent
    for i, line in enumerate(lines):
        m = re.match(rf"^{pad}permissions:\s*([^#]*?)\s*(#.*)?$", line)
        if not m:
            continue
        if m.group(1) == "{}":
            return {}
        if m.group(1):
            raise ValueError(f"읽지 못하는 permissions 꼴: {line.strip()}")
        found = {}
        for sub in lines[i + 1 :]:
            if not sub.strip() or sub.lstrip().startswith("#"):
                continue
            s = re.match(rf"^{pad}  ([a-z-]+):\s*(none|read|write)\s*(#.*)?$", sub)
            if not s:
                break
            found[s.group(1)] = s.group(2)
        return found
    return None


def check(root):
    errors = []
    for path in sorted((root / ".github/workflows").glob("*.y*ml")):
        text = path.read_text(encoding="utf-8")
        for key, body in jobs_of(text).items():
            used = next((m for l in body if (m := re.match(r"^    uses:\s*\./(\S+)", l))), None)
            if not used:
                continue
            limit = permissions_in(body, 4)
            if limit is None:
                limit = permissions_in(text.splitlines(), 0)
            if limit is None:
                errors.append(f"{path.name}: 잡 {key} 에 permissions 상한이 없다")
                continue
            called = (root / used.group(1)).read_text(encoding="utf-8")
            default = permissions_in(called.splitlines(), 0) or {}
            for name, job in jobs_of(called).items():
                need = permissions_in(job, 4)
                for scope, level in (default if need is None else need).items():
                    if LEVEL[level] > LEVEL[limit.get(scope, "none")]:
                        errors.append(f"{path.name}: 잡 {key} 상한에 {scope}: {level} 가 없다 — {used.group(1)} 의 잡 {name} 이 요구한다")
    return errors


if __name__ == "__main__":
    errors = check(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2])
    for e in errors:
        print(f"::error::{e}")
    sys.exit(1 if errors else 0)
