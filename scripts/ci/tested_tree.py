#!/usr/bin/env python3
"""이 코드(git tree)가 PR 검사 전체를 이미 통과했나(#484). release.yml 의 tested 잡이 쓴다.

    python3 scripts/ci/tested_tree.py <tree sha>      # 출력: skip=true|false

증거: PR 검사의 `pr-check` 잡은 모든 잡이 success 인 PR 실행에서만, 체크아웃한 병합 커밋의 tree 를 이름에 넣은
artifact `pr-check-passed-<tree>` 를 올린다. main 의 tree 가 같으면 파일(워크플로 포함)이 하나도 다르지 않다.
artifact 이름은 아무 워크플로나 지을 수 있으므로, 그 실행이 이 저장소 갈래(포크 아님)의 pr-check.yml
pull_request 실행이고 conclusion 이 success 인지 본다. 하나라도 확인 못 하면 false(시험을 돌린다).
환경변수 GH_TOKEN(actions: read)·GITHUB_REPOSITORY.
"""
import json
import os
import subprocess
import sys

WORKFLOW = ".github/workflows/pr-check.yml"


def proof(artifacts, get_run):
    """증거가 되는 run id, 없으면 None."""
    for artifact in artifacts:
        source = artifact.get("workflow_run") or {}
        repo = source.get("repository_id")
        if artifact.get("expired") or repo is None or source.get("head_repository_id") != repo:
            continue
        run = get_run(source["id"])
        if (run.get("path", "").split("@")[0], run.get("event"), run.get("conclusion")) == (WORKFLOW, "pull_request", "success"):
            return source["id"]
    return None


def gh(path):
    return json.loads(subprocess.run(["gh", "api", path], capture_output=True, text=True, check=True, timeout=30).stdout)


def main(tree):
    repo = os.environ["GITHUB_REPOSITORY"]
    try:
        found = gh(f"repos/{repo}/actions/artifacts?name=pr-check-passed-{tree}&per_page=100")["artifacts"]
        run = proof(found, lambda run_id: gh(f"repos/{repo}/actions/runs/{run_id}"))
    except Exception as e:  # 확인 못 하면 시험을 돌린다
        print(f"::warning::통과 증거를 확인하지 못했다: {getattr(e, 'stderr', None) or e}", file=sys.stderr)
        run = None
    if run:
        print(f"tree {tree} 는 PR 검사 run {run} 이 통과했다", file=sys.stderr)
    print(f"skip={'true' if run else 'false'}")


if __name__ == "__main__":
    main(sys.argv[1])
