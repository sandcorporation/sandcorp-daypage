#!/usr/bin/env bash
# CI 시험용 PostgreSQL(#484): 자료 폴더는 tmpfs, 디스크 동기화·JIT 끔. 운영에는 쓰지 않는다.
# services: 는 command 를 못 줘서 -c 를 넘길 수 없다 — 단계에서 직접 띄운다.
#   test-db.sh start   배경으로 띄운다(이미지 받기가 설치 단계와 겹친다)
#   test-db.sh wait    TCP 로 받을 때까지(최대 60초). initdb 중의 임시 서버는 소켓만 열어 여기에 안 걸린다.
set -euo pipefail
image=postgres:17.11-alpine@sha256:18cfe3ef5e6815560c98237d6216d1e5119702fb0f3894c8785dd58b8bbe5d73
log="${RUNNER_TEMP:-/tmp}/ci-db.log"

case "${1:-}" in
  start)
    nohup docker run -d --name ci-db -p 5432:5432 --tmpfs /var/lib/postgresql/data \
      -e POSTGRES_DB=daypage -e POSTGRES_USER=daypage -e POSTGRES_PASSWORD=daypage "$image" \
      -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c jit=off >"$log" 2>&1 &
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
