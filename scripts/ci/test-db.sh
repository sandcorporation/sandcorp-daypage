#!/usr/bin/env bash
# CI 시험용 PostgreSQL(#484): 자료 폴더는 tmpfs, 디스크 동기화·JIT 끔. 운영에는 쓰지 않는다.
# services: 는 command 를 못 줘서 -c 를 넘길 수 없다 — 단계에서 직접 띄운다.
#   test-db.sh start   배경으로 띄운다(이미지 받기가 설치 단계와 겹친다)
#   test-db.sh wait    TCP 로 받을 때까지(최대 60초). initdb 중의 임시 서버는 소켓만 열어 여기에 안 걸린다.
set -euo pipefail
image=postgres:17.11-alpine@sha256:18cfe3ef5e6815560c98237d6216d1e5119702fb0f3894c8785dd58b8bbe5d73
log="${RUNNER_TEMP:-/tmp}/ci-db.log"
flags=(-c fsync=off -c synchronous_commit=off -c full_page_writes=off -c jit=off)

case "${1:-}" in
  start)
    nohup bash "$0" _start >/dev/null 2>&1 &
    ;;
  _start)
    # CI_DB_IMAGE(A10): 마이그레이션까지 구운 DB 이미지(scripts/ci/e2e-db-image.sh). 자료가 이미지 안(PGDATA=/pgdata)에 있어 tmpfs 를 얹지 않는다.
    # 받지 못하면(키가 아직 없음·권한 없음) 보통 이미지로 돌아간다 — 시험은 약해지지 않는다(e2e 스택의 migrate 가 한다).
    if [ -z "${CI_DB_IMAGE:-}" ] || ! docker run -d --name ci-db -p 5432:5432 "$CI_DB_IMAGE" "${flags[@]}" >"$log" 2>&1; then
      docker rm -f ci-db >/dev/null 2>&1 || true
      docker run -d --name ci-db -p 5432:5432 --tmpfs /var/lib/postgresql/data \
        -e POSTGRES_DB=daypage -e POSTGRES_USER=daypage -e POSTGRES_PASSWORD=daypage "$image" "${flags[@]}" >>"$log" 2>&1
    fi
    ;;
  wait)
    for _ in $(seq 300); do
      if docker exec ci-db pg_isready -q -h 127.0.0.1 -U daypage -d daypage 2>/dev/null; then exit 0; fi
      sleep 0.2
    done
    echo "::error::시험 DB 가 뜨지 않았다"
    cat "$log"
    docker logs ci-db || true
    exit 1
    ;;
  *)
    echo "사용법: test-db.sh start|wait" >&2
    exit 2
    ;;
esac
