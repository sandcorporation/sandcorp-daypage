# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## e2e: 펜·터치 경로 (Playwright)

실기기(iPad·펜슬·S펜)가 없어서, 펜·손가락 경로를 실제 Chromium에서 에뮬레이션으로 덮는다(#87). iPad Pro 11 프리셋(터치·모바일)에 CDP `Input.dispatchMouseEvent`(`pointerType: 'pen'`, `force`)로 펜을, `Input.dispatchTouchEvent`로 손가락을 보낸다. 시험은 `e2e/*.spec.ts`, 입력·저장 읽기 도우미는 `e2e/helpers.ts`. 저장된 획·글 상자는 브라우저가 웹소켓으로 보낸 Yjs 갱신을 엿보아 읽는다.

```bash
cd frontend
pnpm e2e                                   # 백엔드(8010)와 프론트 번들(5183)을 알아서 띄우고 돈다
E2E_POSTGRES_DB=daypage_e2e_mine pnpm e2e  # 시험 DB 이름을 따로 줄 때(기본 daypage_e2e)
```

- 필요한 것: `docker compose up -d`의 Postgres·Redis, uv, 그리고 Playwright 브라우저 한 번 `pnpm exec playwright install chromium`(저장소 밖 `~/.cache/ms-playwright`에 받는다. `pnpm install`은 브라우저를 받지 않으므로 운영 Docker 빌드에는 영향이 없다).
- 백엔드는 `e2e/backend.sh`가 띄운다: `DJANGO_DEV_LOGIN=1`, 시험 DB `E2E_POSTGRES_DB`(없으면 만든다)와 Redis 9번 DB만 쓴다. 운영·공유 DB는 쓰지 않는다. 프런트는 `dist-e2e`로 따로 빌드해 `vite preview`로 띄운다(`dist`와 무관, 개발 서버보다 첫 화면이 빨라 시험 한도에 맞는다). 이미 떠 있는 서버가 있으면 그대로 쓴다. 백엔드·프런트 빌드+미리보기·서버 멈춤 스택은 `e2e/up.mjs`가 한 번에 병렬로 띄우고, 셋이 다 응답하면 준비 포트 `E2E_UP_PORT`(8013)가 200을 준다.
- 포트: `E2E_BACKEND_PORT`(8010), `E2E_FRONT_PORT`(5183). Postgres·Redis가 기본 포트가 아니면 `POSTGRES_PORT`(백엔드·중계), `E2E_REDIS_URL`·`E2E_SRV_REDIS_URL`로 준다(예: `redis://127.0.0.1:26379/9`·`/10`). 동시 작업자 수 `E2E_WORKERS`(로컬 기본 2, 14코어 맥에서 4로 전체 약 2분·320칸, `CI`면 늘 1이고 `E2E_WORKERS`를 보지 않는다, #446 — 붐비는 기계에서 4 이상은 3초 한도를 넘는 칸이 생긴다.)
- 서버 멈춤 칸(`e2e/*.serial.spec.ts`, 프로젝트 `serial`): `e2e/stack.mjs`가 백엔드 하나를 더 띄우고(DB `<E2E_POSTGRES_DB>_srv`, Redis 10번 `E2E_SRV_REDIS_URL`) 그 앞에 postgres·redis TCP 중계를 둔다. 시험은 `e2e/server.ts`(`server.dbDown()`·`redisDown()`·`backendStop()` 등)로 중계를 끊고 잇는다. 수용 인원 칸은 `server.capacityOne()`으로 정원을 1명으로 줄인다(스택은 시작할 때 자기 Redis 번호를 비우고, 줄 순번을 0.2초마다 본다) — 공유 Postgres·Redis는 멈추지 않는다. 한 번에 하나씩, 시험 하나 20초. 포트 `E2E_SRV_BACKEND_PORT`(8011)·`E2E_SRV_FRONT_PORT`(5184)·`E2E_SRV_CTL_PORT`(8012).
- 칸마다 계정을 나눌 때 `openNote(page, { kakaoId })`. 칸 사이에 겹치지 않게 하려면 `freshKakaoId()`.
- bfcache 복귀 칸(`e2e/leavehistory-bfcache.spec.ts`): headless shell 은 bfcache 를 지원하지 않아 파일에서 전체 Chromium(`channel: 'chromium'`)을 골라 Playwright 의 bfcache 끔 인자를 뺀다. `pnpm exec playwright install chromium`이 둘 다 받는다(`--only-shell`로 받으면 이 파일이 실패한다).
- 맥에서는 리눅스 키 동작을 쓰는 칸(`End`·`Shift+←`·`Ctrl+B` 글자 고르기: `formatbar.desktop`·`editfocus.desktop`·`sealboundary.desktop`의 일부)이 main에서도 로컬에서 실패한다. 그런 칸은 PR 검사 e2e job(리눅스)을 기준으로 본다.
- 시험 전 `e2e/global-setup.ts`가 브라우저·번들·백엔드를 한 번 데워 첫 칸이 콜드 스타트로 3초를 넘지 않게 한다. iPad 칸은 배율 1(소프트웨어 합성이라 배율 2는 CPU를 두 배 가까이 쓴다). 브라우저는 `127.0.0.1` 밖 이름 풀이를 바로 실패시킨다(`--host-resolver-rules`, index.html의 구글 글꼴이 load를 시험마다 붙잡고 바깥 망에 기대지 않게). CI는 브라우저를 `~/.cache/ms-playwright` 캐시로 받는다(키 = playwright 판).
- 시험 하나는 앞뒤 걸이 포함 **3초**, 재시도 없음(`playwright.config.ts`, `serial` 프로젝트만 20초). 한도를 올리지 않고 준비를 줄인다(로그인·노트 만들기는 API로, CDP 입력은 한꺼번에 보낸다). 고정 대기(`waitForTimeout`·`setTimeout`)는 oxlint가 막는다(`.oxlintrc.json`의 `e2e/**`). 느린 시험은 `test-results/report.json`(시험마다 `duration`)이나 `pnpm e2e --reporter=list`로 본다. 실패한 칸은 `test-results/`에 trace·스크린샷이 남는다(`pnpm exec playwright show-trace <trace.zip>`).
- PR 폭 360·768·1280·iPad 밖의 폭·기기 칸은 `@nightly` 태그로 PR 검사에서 빠지고 main 에서 매일 밤(`.github/workflows/e2e-nightly.yml`) 돈다. `pnpm e2e`는 그 칸을 뺀 나머지, `pnpm e2e:nightly`는 그 칸만 돈다(`e2e/nightly.ts`, 목록과 근거는 `e2e/MATRIX-CUT.md`). 새 크기 칸은 `nightlyFor(width)`·`sizeGroups` 로 같은 규칙을 따른다.
- 칸 사이 브라우저 문맥 재사용은 `E2E_REUSE=1` 일 때만 켠다(기본 끔: 로컬에서 이득이 없었다, `e2e/MOVED.md` 6절). spec 은 `@playwright/test` 대신 `./fixtures` 에서 `test` 를 가져오며(oxlint 가 막는다) 자동 장치가 칸 사이에 남는 것을 되돌린다. 이동 기록 같은 되돌릴 수 없는 것에 기대는 파일은 `e2e/reuse.ts` 목록에 올려 새 문맥으로 돌린다. `E2E_CHROMIUM_ARGS` 로 브라우저 인자(gpu)를 바꾼다.
- 끝나고 시험 DB를 지울 때: `uv run python -c "import psycopg;psycopg.connect('dbname=postgres user=daypage password=daypage host=127.0.0.1',autocommit=True).execute('DROP DATABASE daypage_e2e')"`(backend에서).
