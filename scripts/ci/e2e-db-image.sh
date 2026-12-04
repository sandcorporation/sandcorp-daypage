#!/usr/bin/env bash
# e2e 용 DB 이미지(A10, #500): 마이그레이션까지 적용한 `daypage_e2e` 가 들어 있는 postgres 이미지를 굽는다.
# e2e 스택(backend.sh)이 띄우면서 돌던 migrate 가 「적용할 것 없음」만 확인하게 된다. 운영 이미지가 아니다 — CI 시험 전용이다.
#   e2e-db-image.sh build <이미지:태그>   로컬에 이미지를 만든다(올리는 일은 부른 쪽이 한다)
# 태그는 마이그레이션·uv.lock 해시(hashFiles). 키가 달라지면 이미지를 새로 굽고, 이미지가 낡아도 backend.sh 의 migrate 가 남은 것을 적용한다.
# 자료는 PGDATA=/pgdata(볼륨 밖)에 둔다 — 공식 이미지의 VOLUME 경로의 자료는 docker commit 이 담지 않는다.
set -euo pipefail
ref=${2:?usage: e2e-db-image.sh build <image:tag>}
[ "${1:-}" = build ] || { echo "사용법: e2e-db-image.sh build <이미지:태그>" >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"
base=$(sed -n 's/^image=//p' "$here/test-db.sh")
name=ci-db-bake

docker rm -f "$name" >/dev/null 2>&1 || true
docker run -d --name "$name" -p 5432:5432 -e PGDATA=/pgdata \
  -e POSTGRES_DB=daypage -e POSTGRES_USER=daypage -e POSTGRES_PASSWORD=daypage "$base" \
  -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c jit=off >/dev/null
for _ in $(seq 300); do
  docker exec "$name" pg_isready -q -h 127.0.0.1 -U daypage -d daypage 2>/dev/null && break
  sleep 0.2
done
docker exec "$name" psql -q -h 127.0.0.1 -U daypage -d postgres -c "CREATE DATABASE daypage_e2e"
(cd "$here/../../backend" && POSTGRES_HOST=127.0.0.1 POSTGRES_DB=daypage_e2e uv run python manage.py migrate --noinput -v 0)
docker stop -t 60 "$name" >/dev/null
docker commit --change 'ENV PGDATA=/pgdata' \
  --change 'LABEL org.opencontainers.image.source=https://github.com/sandcorporation/sandcorp-daypage' \
  "$name" "$ref" >/dev/null
docker rm "$name" >/dev/null
