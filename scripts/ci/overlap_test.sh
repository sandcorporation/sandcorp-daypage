#!/usr/bin/env bash
# overlap.sh 시험(C3): 둘 다 통과 / 정적만 실패 / 시험만 실패 / 정적이 시험과 겹쳐 돈다.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
fail=0
check() { # 이름 기대코드 정적 시험
  bash "$here/overlap.sh" "$3" "$4" >/dev/null 2>&1
  rc=$?
  if [ "$rc" -eq "$2" ]; then echo "ok   $1"; else echo "FAIL $1 (종료 $rc, 기대 $2)"; fail=1; fi
}
check "둘 다 통과" 0 'true' 'true'
check "정적만 실패" 1 'false' 'true'
check "시험만 실패" 1 'true' 'false'
check "둘 다 실패" 1 'false' 'false'
# 겹침: 정적이 시험이 시작한 뒤에도 돈다 — 시험이 정적 완료 표지를 보면 실패한다.
marker="$(mktemp -u)"
bash "$here/overlap.sh" "sleep 0.3; touch '$marker'" "[ ! -e '$marker' ]" >/dev/null 2>&1 && echo "ok   겹쳐 돈다" || { echo "FAIL 겹쳐 돌지 않는다"; fail=1; }
rm -f "$marker"
exit "$fail"
