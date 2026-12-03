#!/usr/bin/env python3
"""바뀐 파일이 전부 문서인가(#479). pr-check 의 plan 잡이 쓴다. 「문서」의 정의는 이 파일 한 곳이다.

입력(stdin): NUL 로 나눈 경로 — `git diff --name-only --no-renames -z`
출력: `docs_only=true|false`

문서: `*.md`, `docs/` 아래의 md·그림. 그 밖은 전부 코드로 친다. 빈 목록도 false(전체).
`src/`·`public/` 아래는 md 라도 문서가 아니다(빌드에 들어갈 수 있는 자리).
시험·빌드·검사가 md 를 읽게 되면 그 경로를 READ_BY_CHECKS 에 더한다(지금은 없다).
"""
import sys
from pathlib import PurePosixPath

DOCS_ASSETS = {".md", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp"}
BUILD_FOLDERS = {"src", "public"}
READ_BY_CHECKS: frozenset[str] = frozenset()


def is_doc(path):
    parts = PurePosixPath(path).parts
    if path in READ_BY_CHECKS or BUILD_FOLDERS & set(parts[:-1]):
        return False
    suffix = PurePosixPath(path).suffix
    return suffix == ".md" or (parts[0] == "docs" and suffix in DOCS_ASSETS)


def docs_only(paths):
    return bool(paths) and all(is_doc(p) for p in paths)


if __name__ == "__main__":
    changed = [p for p in sys.stdin.buffer.read().decode("utf-8", "surrogateescape").split("\0") if p]
    print(f"docs_only={'true' if docs_only(changed) else 'false'}")
