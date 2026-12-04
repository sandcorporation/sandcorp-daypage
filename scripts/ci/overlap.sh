#!/usr/bin/env bash
# 정적 검사(lint·typecheck)를 시험과 겹쳐 돈다(C3). 시험 앞에서 차례로 기다리던 몇 초가 준다.
#   bash scripts/ci/overlap.sh '<정적 검사 명령>' '<시험 명령>'
# 정적 검사는 배경으로 돌려 출력을 모았다가 시험 뒤에 한꺼번에 낸다. 둘 중 하나라도 실패하면 실패한다(시험이 먼저 실패해도 정적 결과를 낸다).
set -uo pipefail
static_cmd="${1:?정적 검사 명령}"
test_cmd="${2:?시험 명령}"
log="$(mktemp)"
trap 'rm -f "$log"' EXIT

bash -c "$static_cmd" >"$log" 2>&1 &
static_pid=$!

bash -c "$test_cmd"
test_rc=$?

wait "$static_pid"
static_rc=$?
echo "::group::정적 검사 출력 (종료 코드 $static_rc)"
cat "$log"
echo "::endgroup::"
if [ "$static_rc" -ne 0 ]; then echo "::error::정적 검사 실패"; fi
[ "$test_rc" -eq 0 ] && [ "$static_rc" -eq 0 ]
