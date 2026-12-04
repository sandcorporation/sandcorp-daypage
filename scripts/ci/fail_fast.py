#!/usr/bin/env python3
"""PR 검사에서 잡 하나가 실패하면 이 실행을 취소한다(#484, laurio#1139 방식). pr-check 의 fail-fast 잡이 쓴다.

환경변수 GH_TOKEN(actions: write)·GITHUB_REPOSITORY·GITHUB_RUN_ID. 판정에는 끼지 않는다(판정은 `pr-check` 잡).
API 오류·취소 권한 없음(포크 PR)은 경고만 남긴다 — 느려질 뿐 틀리지 않는다.

`plan` 실패로는 취소하지 않는다: plan 이 실패해도 무거운 잡은 돌아야 하는데(#479), 취소하면 아직 안 뜬
필수 잡이 skipped(=통과)가 된다.
"""
import json
import os
import subprocess
import time

FAILED = {"failure", "timed_out"}
IGNORED = {"plan", "fail-fast", "pr-check"}
DONE_JOB = "pr-check"  # needs 가 모두 끝나야 목록에 나타난다
INTERVAL_S = 5
DEADLINE_S = 600


def decide(jobs):
    """("cancel", 처음 실패한 잡) · ("done", None) · ("wait", None)"""
    failed = [j for j in jobs if j["conclusion"] in FAILED and j["name"] not in IGNORED]
    if failed:
        return "cancel", min(failed, key=lambda j: j["completed_at"] or "")["name"]
    if any(j["name"] == DONE_JOB for j in jobs):
        return "done", None
    return "wait", None


def gh(*args):
    return subprocess.run(["gh", "api", *args], capture_output=True, text=True, check=True, timeout=30).stdout


def main():
    run = f"repos/{os.environ['GITHUB_REPOSITORY']}/actions/runs/{os.environ['GITHUB_RUN_ID']}"
    deadline = time.monotonic() + DEADLINE_S
    while time.monotonic() < deadline:
        try:
            action, name = decide(json.loads(gh(f"{run}/jobs?filter=latest&per_page=100"))["jobs"])
            if action == "done":
                return
            if action == "cancel":
                print(f"::error::처음 실패한 잡: {name} — 나머지를 취소한다")
                gh("-X", "POST", f"{run}/cancel")
                return
        except (subprocess.SubprocessError, ValueError, KeyError) as e:
            print(f"::warning::fail-fast: {getattr(e, 'stderr', None) or e}")
        time.sleep(INTERVAL_S)


if __name__ == "__main__":
    main()
