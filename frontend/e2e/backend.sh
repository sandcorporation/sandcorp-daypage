#!/usr/bin/env bash
# e2e용 백엔드: 따로 이름 붙인 시험 DB를 만들고 마이그레이션한 뒤 개발 로그인(DJANGO_DEV_LOGIN)으로 띄운다.
# 운영 DB·공유 DB를 쓰지 않는다: E2E_POSTGRES_DB(기본 daypage_e2e)와 Redis 9번 DB만 쓴다.
set -euo pipefail
cd "$(dirname "$0")/../../backend"
export POSTGRES_DB="${E2E_POSTGRES_DB:-daypage_e2e}"
export REDIS_URL="${E2E_REDIS_URL:-redis://127.0.0.1:6379/9}"
export DJANGO_DEV_LOGIN=1
export DJANGO_DEBUG=1
export DJANGO_CSRF_TRUSTED_ORIGINS="http://127.0.0.1:${E2E_FRONT_PORT:-5183},http://localhost:${E2E_FRONT_PORT:-5183}"
# DB 만들기·마이그레이션·운영자 표시·서버 기동을 파이썬 프로세스 하나에서 한다(#421: 프로세스마다 Django를 다시 읽던 3~4초를 없앤다).
# 서버 멈춤 스택(stack.mjs)이 백엔드를 다시 띄울 때는 마이그레이션·운영자 표시를 건너뛴다(E2E_SKIP_MIGRATE=1).
# 사진 저장소는 프로세스 안의 메모리 저장소로 둔다(사진을 올리는 시험이 실제 Photo 행을 만든다, #295).
# client-config의 photos는 그대로 꺼져 있어 사진을 쓰는 시험만 client-config를 바꿔 켠다.
exec uv run python - <<'PY'
import os

import psycopg
import uvicorn
from psycopg import sql

name = os.environ["POSTGRES_DB"]
with psycopg.connect(
    dbname="postgres",
    user=os.environ.get("POSTGRES_USER", "daypage"),
    password=os.environ.get("POSTGRES_PASSWORD", "daypage"),
    host=os.environ.get("POSTGRES_HOST", "127.0.0.1"),
    port=os.environ.get("POSTGRES_PORT", "5432"),
    autocommit=True,
) as c:
    if not c.execute("SELECT 1 FROM pg_database WHERE datname = %s", (name,)).fetchone():
        c.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))

from config.asgi import application  # noqa: E402  (Django 설정을 읽는다)
from daypage import photos  # noqa: E402

if os.environ.get("E2E_SKIP_MIGRATE") != "1":
    from django.core.management import call_command
    from django.db import connections

    call_command("migrate", interactive=False, verbosity=0)
    # 운영 조치(노트 닫기·정지)를 거는 칸이 쓰는 운영자: 개발 로그인 kakao_id 8999(helpers.ts의 STAFF_KAKAO_ID)
    from daypage.models import User

    User.objects.filter(pk=User.objects.get_or_create_kakao(8999).pk).update(is_staff=True)
    connections.close_all()

photos.set_store(photos.MemoryStore())
uvicorn.run(application, port=int(os.environ.get("E2E_BACKEND_PORT", "8010")), log_level="warning", access_log=False, lifespan="off")
PY
