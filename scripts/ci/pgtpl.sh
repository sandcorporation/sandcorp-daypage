#!/usr/bin/env bash
# 마이그레이션이 적용된 시험 DB 덤프(A3, #500). 시험 DB(`test_daypage`)는 시험 프로세스마다 migrate 로 새로 만들어졌다.
# main 의 release-cache.yml 이 마이그레이션 해시 키(`pgtpl-<해시>`)로 덤프를 저장하고, PR 검사 backend 잡은 복원만 해서 이 덤프로 DB 를 만든다.
#   pgtpl.sh build <파일>   test-db.sh 로 띄운 DB 에 migrate 한 test_daypage 를 <파일>에 덤프한다 (backend 에서 부른다)
#   pgtpl.sh load <파일>    <파일>로 test_daypage 를 만든다. 파일이 없으면 아무것도 하지 않는다(pytest 가 migrate 로 만든다).
#                           성공하면 단계 출력 `reuse=--reuse-db` 를 GITHUB_OUTPUT 에 남긴다.
# 덤프가 낡아도(마이그레이션이 더 있어도) pytest-django --reuse-db 가 남은 migrate 를 적용하니 시험은 약해지지 않는다.
set -euo pipefail
db=test_daypage

psql_in() { docker exec -i ci-db psql -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -U daypage "$@"; }

case "${1:-}" in
  build)
    out=${2:?usage: pgtpl.sh build <file>}
    psql_in -d postgres -c "CREATE DATABASE $db"
    POSTGRES_DB=$db uv run python manage.py migrate --noinput -v 0
    mkdir -p "$(dirname "$out")"
    docker exec ci-db pg_dump -h 127.0.0.1 -U daypage --no-owner --no-privileges "$db" >"$out"
    ;;
  load)
    in=${2:?usage: pgtpl.sh load <file>}
    [ -s "$in" ] || { echo "덤프 없음 — pytest 가 migrate 한다"; exit 0; }
    psql_in -d postgres -c "CREATE DATABASE $db"
    psql_in -d "$db" <"$in" >/dev/null
    echo "reuse=--reuse-db" >>"${GITHUB_OUTPUT:-/dev/null}"
    ;;
  *)
    echo "사용법: pgtpl.sh build|load <파일>" >&2
    exit 2
    ;;
esac
