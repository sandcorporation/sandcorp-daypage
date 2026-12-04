#!/usr/bin/env bash
# 공식 Playwright 이미지에서 e2e 를 돈다(D9, #500): 브라우저·시스템 라이브러리·글꼴을 설치·캐시 복원 없이 이미지에서 쓴다.
# 스택(DB·Redis)과 의존성 설치는 러너에서 그대로 하고, 시험 프로세스만 이 컨테이너에서 돈다 — `--network host` 로 러너의 포트를 그대로 본다.
# node·uv·파이썬은 러너의 것을 마운트해 쓴다(.venv 와 node_modules 가 그 경로를 가리킨다). 이미지 판은 frontend 의 @playwright/test 와 같아야 한다.
#   e2e-in-image.sh [명령…]   기본 `pnpm e2e`. 작업 폴더에서 부른다(frontend).
#   e2e-in-image.sh pull      이미지만 받는다(설치 단계와 겹치게 일찍 부른다)
set -euo pipefail
image=mcr.microsoft.com/playwright:v1.64.1-noble@sha256:2f05f8a734509a7b3f26a912639488ee08f58a7b292d14d62271bcff9038768f
if [ "${1:-}" = pull ]; then exec docker pull -q "$image"; fi
cmd=("${@:-pnpm}")
[ "$#" -gt 0 ] || cmd=(pnpm e2e)

envs=()
while IFS='=' read -r k _; do
  case "$k" in POSTGRES_* | REDIS_URL | UV_* | COREPACK_* | E2E_* | DAYPAGE_* | CI | HOME) envs+=(-e "$k") ;; esac
done < <(env)
bins="$(dirname "$(command -v node)"):$(dirname "$(command -v uv)")"

# 이미지에는 libpq 가 없다(psycopg 가 시스템 libpq 를 쓴다). 러너의 libpq 와 그 의존 라이브러리를 모아 마운트한다(libc 류는 이미지 것을 쓴다).
libs="${RUNNER_TEMP:-/tmp}/hostlibs"
mkdir -p "$libs"
ldd /usr/lib/x86_64-linux-gnu/libpq.so.5 | awk '$3 ~ /^\// {print $3}' | grep -Ev '/(libc|libm|libdl|libpthread|librt|libresolv)\.so' | while read -r f; do cp -L "$f" "$libs/"; done
cp -L /usr/lib/x86_64-linux-gnu/libpq.so.5 "$libs/"

exec docker run --rm --network host --ipc=host --user "$(id -u):$(id -g)" \
  -v "$GITHUB_WORKSPACE:$GITHUB_WORKSPACE" -v "$HOME:$HOME" -v /opt/hostedtoolcache:/opt/hostedtoolcache:ro \
  -v /etc/passwd:/etc/passwd:ro -v /etc/group:/etc/group:ro \
  -v "$libs:/opt/hostlibs:ro" -e LD_LIBRARY_PATH="/opt/hostlibs:${LD_LIBRARY_PATH:-}" \
  -w "$PWD" "${envs[@]}" -e "PATH=$bins:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" \
  "$image" "${cmd[@]}"
