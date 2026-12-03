#!/usr/bin/env python3
"""밤 e2e 가 잡 한도를 넘어 cancelled 로 끝나지 않게 하는 약속을 본다(#458).

  python3 scripts/ci/nightly-timeout.py [저장소 루트]

잡 단위 시간 초과는 failure 가 아니라 cancelled 라서 `if: failure()` 인 artifact·알림 단계가 돌지 않는다.
그래서 시험이 잡 한도 전에 실패로 끝나야 한다. 보는 것(표준 라이브러리만 쓴다):
  1. e2e-nightly.yml 잡 `timeout-minutes` 와 frontend/playwright.config.ts 의 `NIGHTLY_GLOBAL_TIMEOUT`(밤일 때 globalTimeout)이 있다.
  2. 시험 한도가 잡 한도보다 MARGIN_S 초 이상 작다(준비 약 30초 + 정리·artifact·알림 약 20초가 들어갈 자리).
  3. artifact 올리기와 `gh issue create` 알림 단계는 `if: failure()` 다. `cancelled()` 로 넓히지 않는다.
  4. 시험 단계(`pnpm e2e:nightly`)에 `continue-on-error` 가 없다(실패가 잡 실패로 이어져야 알림이 돈다).
"""
import re
import sys
from pathlib import Path

MARGIN_S = 45  # 준비(pr-check e2e 잡 실측 27초) + 정리·artifact·알림(약 20초)

root = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[2])
wf_path = root / ".github/workflows/e2e-nightly.yml"
cfg_path = root / "frontend/playwright.config.ts"
errors: list[str] = []

try:
    wf = wf_path.read_text(encoding="utf-8")
    cfg = cfg_path.read_text(encoding="utf-8")
except OSError as e:
    print(f"읽을 수 없음: {e}")
    sys.exit(1)

# 주석을 걷어 낸다(주석 속 말이 단언을 속이지 못하게). 따옴표 안 `#` 은 이 파일들에 없다.
wf_lines = [re.sub(r"\s+#.*$", "", ln) if not ln.lstrip().startswith("#") else "" for ln in wf.splitlines()]
cfg_code = "\n".join(re.sub(r"//.*$", "", ln) for ln in cfg.splitlines())

job = next((ln for ln in wf_lines if re.match(r"^    timeout-minutes:\s*\d+\s*$", ln)), None)
if job is None:
    errors.append("e2e-nightly.yml: 잡 `timeout-minutes` 가 없다")
    job_s = None
else:
    job_s = int(job.split(":")[1]) * 60

m = re.search(r"const\s+NIGHTLY_GLOBAL_TIMEOUT\s*=\s*([\d_]+)\s*$", cfg_code, re.M)
if not m:
    errors.append("playwright.config.ts: `const NIGHTLY_GLOBAL_TIMEOUT = <ms>` 가 없다")
    test_s = None
else:
    test_s = int(m.group(1).replace("_", "")) / 1000
if not re.search(r"^\s*globalTimeout:\s*nightly\s*\?\s*NIGHTLY_GLOBAL_TIMEOUT\s*:\s*undefined\s*,", cfg_code, re.M):
    errors.append("playwright.config.ts: `globalTimeout: nightly ? NIGHTLY_GLOBAL_TIMEOUT : undefined` 가 없다")

if job_s is not None and test_s is not None and test_s > job_s - MARGIN_S:
    errors.append(
        f"시험 한도 {test_s:g}초가 잡 한도 {job_s}초보다 {MARGIN_S}초 이상 작아야 한다(준비·정리·알림 자리)"
    )

# 단계 나누기: `      - ` 로 시작하는 줄이 새 단계
steps: list[list[str]] = []
for ln in wf_lines:
    if re.match(r"^      - ", ln):
        steps.append([ln])
    elif steps and (ln.startswith("        ") or not ln.strip()):
        steps[-1].append(ln)


def cond(step: list[str]) -> str | None:
    for ln in step:
        m = re.match(r"^(?:      - |        )if:\s*(.*?)\s*$", ln)
        if m:
            return m.group(1)
    return None


def has(step: list[str], pat: str) -> bool:
    return any(re.search(pat, ln) for ln in step)


alert = [s for s in steps if has(s, r"gh issue create")]
upload = [s for s in steps if has(s, r"actions/upload-artifact@")]
run = [s for s in steps if has(s, r"pnpm e2e:nightly")]
if len(alert) != 1:
    errors.append(f"e2e-nightly.yml: `gh issue create` 알림 단계가 하나여야 한다(지금 {len(alert)})")
if len(upload) != 1:
    errors.append(f"e2e-nightly.yml: upload-artifact 단계가 하나여야 한다(지금 {len(upload)})")
if len(run) != 1:
    errors.append(f"e2e-nightly.yml: `pnpm e2e:nightly` 단계가 하나여야 한다(지금 {len(run)})")
for name, group in (("알림", alert), ("artifact", upload)):
    for s in group:
        c = cond(s)
        if c != "failure()":
            errors.append(f"e2e-nightly.yml: {name} 단계의 `if:` 는 `failure()` 여야 한다(지금 {c!r})")
if any("cancelled()" in ln for ln in wf_lines):
    errors.append("e2e-nightly.yml: `cancelled()` 를 쓰지 않는다(시험이 한도 전에 실패로 끝나게 해 푼다)")
for s in run:
    if has(s, r"continue-on-error"):
        errors.append("e2e-nightly.yml: 시험 단계에 `continue-on-error` 를 두지 않는다")
    if has(s, r"timeout-minutes:") and job_s is not None:
        errors.append("e2e-nightly.yml: 시험 한도는 playwright globalTimeout 하나로 둔다(단계 timeout-minutes 는 report.json 을 남기지 못한다)")

if errors:
    for e in errors:
        print(f"밤 e2e 한도: {e}")
    sys.exit(1)
print(f"밤 e2e 한도 통과: 시험 {test_s:g}초 < 잡 {job_s}초 - {MARGIN_S}초, 알림·artifact 는 failure()")
