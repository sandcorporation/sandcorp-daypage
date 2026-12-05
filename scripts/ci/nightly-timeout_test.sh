#!/usr/bin/env bash
# scripts/ci/nightly-timeout.py 시험 — 실제 파일을 임시 폴더에 복사해 값을 틀리게 바꾼 뒤 빨강인지 본다(#458).
#   bash scripts/ci/nightly-timeout_test.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
script="$here/nightly-timeout.py"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
wf=.github/workflows/e2e-nightly.yml
cfg=frontend/playwright.config.ts

pass=0 fail=0
# 이름, 기대 종료코드, 출력에 있어야 할 말, 바꿀 파일, sed 식(없으면 그대로)
check() {
  local name="$1" want_rc="$2" want_out="$3" file="${4:-}" expr="${5:-}"
  local dir="$tmp/$((pass + fail))" out rc=0
  mkdir -p "$dir/.github/workflows" "$dir/frontend"
  cp "$root/$wf" "$dir/$wf"
  cp "$root/$cfg" "$dir/$cfg"
  [ -z "$file" ] || sed -E -i.bak "$expr" "$dir/$file"
  out="$(python3 "$script" "$dir" 2>&1)" || rc=$?
  if [ "$rc" = "$want_rc" ] && grep -qF -- "$want_out" <<<"$out"; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    echo "실패: $name (rc=$rc 기대 $want_rc)"; printf '  | %s\n' "$out"
  fi
}

check '지금 저장소는 통과' 0 '통과'
check '시험 한도가 잡 한도(600초)와 같으면 실패' 1 '작아야 한다' "$cfg" 's/(NIGHTLY_GLOBAL_TIMEOUT = )[0-9_]+/\1600_000/'
check '여유가 45초보다 작으면 실패' 1 '작아야 한다' "$cfg" 's/(NIGHTLY_GLOBAL_TIMEOUT = )[0-9_]+/\1560_000/'
check '잡 한도를 줄여 시험 한도가 넘으면 실패' 1 '작아야 한다' "$wf" 's/^    timeout-minutes: 10$/    timeout-minutes: 9/'
check 'globalTimeout 을 밤 설정에서 빼면 실패' 1 'globalTimeout' "$cfg" 's/^  globalTimeout:.*$//'
check '알림 단계가 always() 면 실패' 1 'always()' "$wf" 's/^      - if: failure\(\)$/      - if: always()/'
check 'cancelled() 를 쓰면 실패' 1 'cancelled()' "$wf" 's/^      - if: failure\(\)$/      - if: failure() || cancelled()/'
check '시험 단계에 continue-on-error 를 달면 실패' 1 'continue-on-error' "$wf" 's/^      - run: pnpm e2e:nightly$/      - { continue-on-error: true, run: pnpm e2e:nightly }/'

echo "nightly-timeout.py 시험: 통과 $pass, 실패 $fail"
[ "$fail" = 0 ]
