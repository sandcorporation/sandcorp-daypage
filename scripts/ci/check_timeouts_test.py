#!/usr/bin/env python3
"""check_timeouts.py 시험: 임시 저장소에 워크플로를 쓰고 통과·실패를 본다."""
import tempfile
from pathlib import Path

import check_timeouts as ct

FILE = "name: x\non: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n{extra}    steps: []\n  b:\n    uses: ./.github/workflows/y.yml\n"


def run(extra, name="x.yml"):
    with tempfile.TemporaryDirectory() as d:
        wf = Path(d) / ".github/workflows"
        wf.mkdir(parents=True)
        (wf / name).write_text(FILE.format(extra=extra))
        saved = dict(ct.EXCEPTIONS)
        ct.EXCEPTIONS.clear()
        try:
            return ct.check(Path(d))
        finally:
            ct.EXCEPTIONS.update(saved)


assert run("    timeout-minutes: 3\n") == [], "3분은 통과(uses 잡은 건너뜀)"
assert any("없다" in e for e in run("")), "한도 없음은 실패"
assert any("4분" in e for e in run("    timeout-minutes: 4\n")), "3분 초과는 실패"
print("ok")
