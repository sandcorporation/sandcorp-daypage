#!/usr/bin/env python3
"""워크플로 잡의 `timeout-minutes` 를 본다(E4·E5).

  python3 scripts/ci/check_timeouts.py [저장소 루트]

규칙(표준 라이브러리만 쓴다):
  1. `.github/workflows/*.yml` 의 모든 잡에 `timeout-minutes` 가 있다. 다른 워크플로를 부르는 잡(`uses:`)은 못 쓰니 건너뛴다.
  2. 값은 DEFAULT_MAX(3분) 이하다. 넘는 잡은 아래 EXCEPTIONS 에 이름과 한도·까닭이 있어야 하고, 그 한도를 넘지 않는다.
예외를 더하는 일은 저장소 주인이 정한다. 예외가 잡 이름과 안 맞으면(지워졌거나 바뀜) 그것도 실패다 — 낡은 예외를 남기지 않는다.
"""
import re
import sys
from pathlib import Path

DEFAULT_MAX = 3
# (워크플로 파일, 잡 키) -> (한도 분, 까닭)
EXCEPTIONS = {
    ("pr-check.yml", "e2e"): (6, "항목 123 대표 결정 — PR e2e 한 묶음(쪼개지 않는다)"),
    ("e2e-nightly.yml", "e2e-nightly"): (4, "밤 e2e 한 묶음. 시험 globalTimeout 이 잡 한도 안에서 먼저 실패로 끝나게 한다(#458)"),
    ("image.yml", "build"): (25, "arm64 이미지 굽기. 층 캐시가 비면 3분을 넘는다 — 측정은 docs/ci/techniques.md"),
}


def jobs_of(text):
    """{잡 키: 그 잡의 줄들}. 들여쓰기 2칸의 키를 잡으로 본다."""
    lines = text.splitlines()
    try:
        start = next(i for i, l in enumerate(lines) if l.rstrip() == "jobs:")
    except StopIteration:
        return {}
    jobs, key = {}, None
    for l in lines[start + 1 :]:
        if l and not l.startswith(" "):
            break
        m = re.match(r"^  ([A-Za-z0-9_-]+):\s*(#.*)?$", l)
        if m:
            key = m.group(1)
            jobs[key] = []
        elif key is not None:
            jobs[key].append(l)
    return jobs


def check(root):
    errors, seen = [], set()
    for path in sorted((root / ".github/workflows").glob("*.y*ml")):
        for key, body in jobs_of(path.read_text(encoding="utf-8")).items():
            if any(re.match(r"^    uses:", l) for l in body):
                continue
            seen.add((path.name, key))
            m = next((re.match(r"^    timeout-minutes:\s*(\d+)\s*(#.*)?$", l) for l in body if re.match(r"^    timeout-minutes:", l)), None)
            if not m:
                errors.append(f"{path.name}: 잡 {key} 에 timeout-minutes 가 없다")
                continue
            minutes = int(m.group(1))
            limit = EXCEPTIONS.get((path.name, key), (DEFAULT_MAX, ""))[0]
            if minutes > limit:
                errors.append(f"{path.name}: 잡 {key} 한도 {minutes}분 > {limit}분 — 한도를 올리지 말고 원인을 줄인다")
    for name_key in EXCEPTIONS:
        if name_key not in seen:
            errors.append(f"EXCEPTIONS 의 {name_key[0]}:{name_key[1]} 가 워크플로에 없다 — 낡은 예외를 지운다")
    return errors


if __name__ == "__main__":
    errors = check(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2])
    for e in errors:
        print(f"::error::{e}")
    sys.exit(1 if errors else 0)
