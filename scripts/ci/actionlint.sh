#!/usr/bin/env bash
# 워크플로 문법·표현식 검사(F9, actionlint). push 앞(.githooks/pre-commit)과 PR 검사(deploy-test 잡)에서 같은 것을 돈다.
#   bash scripts/ci/actionlint.sh
# 이미 깔린 actionlint 가 있으면 그것을 쓰고, 없으면 고정 판(체크섬 확인)을 받아 쓴다. 로컬 맥은 brew install actionlint.
set -euo pipefail
cd "$(dirname "$0")/../.."
version=1.7.7
sha256=023070a287cd8cccd71515fedc843f1985bf96c436b7effaecce67290e7e0757 # actionlint_${version}_linux_amd64.tar.gz

bin="$(command -v actionlint || true)"
if [ -z "$bin" ]; then
  [ "$(uname -s)-$(uname -m)" = "Linux-x86_64" ] || { echo "actionlint 가 없다 — brew install actionlint" >&2; exit 1; }
  dir="$(mktemp -d)"
  trap 'rm -rf "$dir"' EXIT
  curl -fsSL --retry 3 -o "$dir/al.tgz" "https://github.com/rhysd/actionlint/releases/download/v${version}/actionlint_${version}_linux_amd64.tar.gz"
  echo "$sha256  $dir/al.tgz" | sha256sum -c - >/dev/null
  tar -xzf "$dir/al.tgz" -C "$dir" actionlint
  bin="$dir/actionlint"
fi
"$bin" -color
