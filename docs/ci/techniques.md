# CI·시험 속도 기법 대조 (정본 67개)

정본: Sandcorp 공통 기법 목록(A1~G5, 67개). 이 표는 이 저장소 체크아웃에서 하나씩 확인한 결과다(#497).
상태: **씀** · **해당 없음**(까닭: (a) 이 저장소에 대상이 없다 · (b) 켜고 끈 실측으로 더 느려진다, 수치 병기 · (c) 대표 결정). 파일 약칭: `pr` = `.github/workflows/pr-check.yml`.

## A. DB·시험 기반
| ID | 상태 | 근거·까닭 |
|---|---|---|
| A1 tmpfs + fsync 끔 | 씀 | `scripts/ci/test-db.sh:9`(`fsync=off`, `synchronous_commit=off`, `full_page_writes=off`, `jit=off`), `:20`(`--tmpfs`) |
| A2 DB 배경 기동 + 준비 기다림 | 씀 | `test-db.sh start`(`:12~13`, 이미지 받기가 설치와 겹침) → `test-db.sh wait`(`:24`, `pg_isready` 폴링): `pr:134`, `pr:162` |
| A3 템플릿 DB 복제 | 씀 | 마이그레이션 적용본 덤프를 캐시(`pgtpl-<마이그레이션·uv.lock 해시>`)에서 복원해 `test_daypage` 를 만들고 pytest 는 `--reuse-db`: `pr:148~157`, `pr:163`, `scripts/ci/pgtpl.sh`. 저장은 `release-cache.yml` `pgtpl` 잡(`:126~`). 없으면 pytest 가 migrate 한다. 편차가 커서 켜고 끈 실측은 생략, 다 켜고 한도 안(backend 60초) |
| A4 비밀번호 해시 MD5 | 해당 없음 | 비밀번호 로그인이 없다: 카카오 로그인만, 사용자는 `set_unusable_password()`(`backend/daypage/models.py:13`), `contrib.admin` 없음, 운영자 API 는 키 인증(`daypage/admin_api.py:24`) |
| A5 해시 지킴 시험 | 해당 없음 | A4 와 같은 까닭 — 지킬 가벼운 해시가 없다 |
| A6 URLconf 미리 읽기 | 씀 | `backend/tests/conftest.py:76` (`_load_urlconf_before_any_test`, session autouse) |
| A7 쓴 표만 flush | 씀 | `backend/tests/fast_flush.py`: `transaction=True` 시험 끝에 post_migrate 없이 앱 표만 한 문장 TRUNCATE. 해석 못 한 문장·Django 소유 표 쓰기·`reset_sequences` 등이면 전체 flush 로 돌아간다. 시험 `test_fast_flush.py` |
| A8 CPU 한도 훅 | 씀 | `backend/tests/conftest.py:29~72` (한도 1.0초, `DAYPAGE_TEST_CPU_LIMIT`) |
| A9 무거운 모듈·자식 미리 띄움 | 씀 | `backend/tests/conftest.py:84` `_preload_heavy_modules`(boto3·celery·pycrdt·ninja 등을 준비 단계에서 읽음). forkserver·`warm_backend` 는 해당 없음: 자식 프로세스 시험이 `test_health.py` 의 `sh -c` 하나뿐 |
| A10 마이그레이션 적용 DB 이미지 | 씀 | e2e 용 DB(`daypage_e2e`)를 마이그레이션까지 구운 CI 전용 이미지 `ghcr.io/sandcorporation/daypage-ci-db:<마이그레이션·uv.lock 해시>`: `scripts/ci/e2e-db-image.sh`, 받기 `test-db.sh:16~21`(`CI_DB_IMAGE`, 못 받으면 보통 이미지) · `pr:263~274`, 굽기·올리기 `release-cache.yml` `e2e-db` 잡(`:170~`). 운영 이미지·운영 compose 와 무관. 편차가 커서 켜고 끈 실측은 생략, 다 켜고 한도 안(e2e 245초) |
| A11 진짜 모델 시험 마커 분리 | 해당 없음 | 실제 모델·임베딩을 부르는 시험이 없다(LLM·임베딩 기능 없음) |
| A12 시험 바깥 망 해석 차단 | 씀 | `backend/tests/no_network.py`: `socket.getaddrinfo` 를 막고 localhost·루프백·testserver·`POSTGRES_HOST`·`REDIS_HOST` 만 허용. 시험 `test_no_network.py` |

## B. 캐시·이미지
| ID | 상태 | 근거·까닭 |
|---|---|---|
| B1 main 만 캐시 저장, PR 은 복원만 | 씀 | PR·밤 잡은 `actions/cache/restore`(`pr:140`, `pr:149`, `pr:280`, `.github/actions/setup-pnpm/action.yml`), 저장은 `.github/workflows/release-cache.yml`(main push·매주·수동). release 는 같은 tree 면 검사를 건너뛰어(G1) 거기서 저장이 안 되므로 따로 둔다 |
| B2 corepack 캐시 + 망 끔 | 씀 | `.github/actions/setup-pnpm/action.yml`: `corepack enable`, 캐시(`~/.cache/node/corepack`) 복원, `timeout 30 corepack install`, `COREPACK_ENABLE_NETWORK=0`. `npm install -g pnpm` 을 대체 |
| B3 node_modules 캐시 키에 소스 해시 | 씀 | `.github/actions/setup-pnpm/action.yml:50~58`: `<dir>/node_modules` 를 `nm-<os>-<dir>-node22-<packageManager>-<잠금·package.json 해시>` 로 복원하고 적중이면 `pnpm install` 을 건너뛴다. 저장은 `release-cache.yml` `pnpm` 잡(`:91~`). 이 저장소의 node_modules 에는 소스 복사본(로컬 패키지 의존)이 없어 소스 해시는 키에 넣지 않는다. 편차가 커서 켜고 끈 실측은 생략, 다 켜고 한도 안(frontend 141초) |
| B4 uv·mypy 캐시 | 씀 | uv 캐시 복원 `pr:140`, 저장 때 `uv cache prune --ci`(`release-cache.yml` uv 잡). mypy 는 쓰지 않는다(해당 없음) |
| B5 Playwright 판 일치·브라우저 캐시 | 씀 | 키가 `playwright --version`(`e2e-nightly.yml:66~72`), 적중이면 `ldd` 로 시스템 라이브러리 확인(`e2e-nightly.yml:76~83`). `@playwright/test` 는 `frontend/package.json` 에 정확한 판(1.64.1)으로 고정 |
| B6 이미지를 한 번 굽고 레지스트리로 받기 | 씀 | `image.yml` 이 main 마다 한 번 굽고 ghcr `<이름>:<sha>` 로 올리면 배포가 그 태그를 받는다. PR 검사는 이미지를 쓰지 않고 service container 를 쓴다 |
| B7 bake·containerd·zstd 이미지 캐시 | 씀 | `image.yml` 레지스트리 층 캐시(mode=max)에 zstd 압축(`compression=zstd,compression-level=3,force-compression=true`)을 더함. bake·containerd 는 해당 없음: 이미지 둘이 matrix 로 따로 러너에서 병렬로 굽혀 bake 로 합치면 직렬이 된다 |
| B8 내용 해시 태그 이미지 | 씀 | `image.yml` 의 `content` 단계: 입력(git 트리 ID)의 해시로 `content-<해시>` 태그를 올리고, 이미 있으면 굽지 않고 `imagetools create` 로 sha 태그만 붙인다. 배포는 sha 태그만 본다 |
| B9 배경 설치·미리 받기 | 씀 | 시험 DB 이미지를 배경으로 받으며 의존성을 설치한다(`pr:134` start, `pr:162` wait). e2e 는 Playwright 이미지도 설치와 겹쳐 받는다(`pr:270~271`) |
| B10 외부 이미지 고정 | 씀 | `scripts/ci/pinned-images.sh`(deploy-test 가 compose·워크플로·Dockerfile 의 `image:`·`FROM` digest 고정을 검사), `test-db.sh:8` postgres digest 고정 |
| B11 arm64 네이티브 러너 | 씀 | `image.yml:37` `ubuntu-24.04-arm`, registry buildcache `image.yml:96~97` |
| B12 도구 설치 apt 폴백 | 씀 | 밤 e2e 의 시스템 라이브러리는 러너에 이미 있는지 먼저 보고 모자랄 때만 apt 로 깐다(`e2e-nightly.yml:76~83`). PR e2e 는 공식 이미지라 설치가 없다(D9) |
| B13 git 의존성 insteadOf https | 해당 없음 | (a) git 의존성이 없다: `backend/pyproject.toml`·`frontend`·`admin` 의 package.json 에 `git+` 주소가 없다 |

## C. 대기·준비
| ID | 상태 | 근거·까닭 |
|---|---|---|
| C1 고정 대기 lint | 씀 | `backend/pyproject.toml` ruff `TID251`(`time.sleep`·`asyncio.sleep`), `frontend/.oxlintrc.json` `no-restricted-globals` |
| C2 준비 폴링 | 씀 | `test-db.sh wait`, `frontend/e2e/up.mjs`(준비 포트 폴링) |
| C3 정적 검사를 시험과 겹쳐 돌리기 | 씀 | `scripts/ci/overlap.sh`: frontend `lint·typecheck ∥ vitest`(`pr:197`), admin `typecheck ∥ vitest`(`pr:222`). 백엔드는 ruff 가 0초라 겹치지 않는다 |
| C4 시계 lint | 씀 | `backend/pyproject.toml` banned-api: `datetime.now`·`today`·`timezone.now` 금지(시험은 `daypage.clock.now` 를 고정) |
| C5 서버 미리 기동·재사용 | 씀 | `frontend/e2e/up.mjs`(백엔드·미리보기·서버 멈춤 스택을 한 번에 병렬 기동), `playwright.config.ts:79` `reuseExistingServer: true` |

## D. e2e
| ID | 상태 | 근거·까닭 |
|---|---|---|
| D1 시험당 3초·retries 0·workers 1 | 씀 | `frontend/playwright.config.ts:17`(CI 일꾼 1), `:36~37` |
| D2 trace retain-on-failure | 씀 | `playwright.config.ts:49` |
| D3 빌드본 미리보기 서빙 | 씀 | `e2e/up.mjs` 가 `vite build` 뒤 `vite preview` |
| D4 결정적 가짜 외부 | 씀 | 외부 모델 호출 자체가 없다. 카카오는 개발 로그인(`e2e/backend.sh:8`), 사진 저장소는 메모리(`:48`) |
| D5 폭·기기 행렬 축소 + 밤 잡 | 씀 | `.github/workflows/e2e-nightly.yml`(`@nightly` 칸, 매일 03:17 KST) |
| D6 외부 글꼴·망 차단 | 씀 | `playwright.config.ts:54` `--host-resolver-rules` |
| D7 헤드리스 셸 chromium 직접 설치 | 해당 없음 | (a) 대상이 없다: 전체 Chromium 이 필요하다(`e2e/leavehistory-bfcache.spec.ts:9` 의 `channel: 'chromium'`), 헤드리스 셸만 받는 칸이 없다 |
| D8 e2e 요약 + 실패 시 artifact | 씀 | `scripts/ci/playwright_report.py` 로 단계 요약(`pr:295`), 실패 때만 `e2e-results` artifact 업로드(`pr:297~`) |
| D9 공식 Playwright 이미지에서 e2e | 씀 | `scripts/ci/e2e-in-image.sh`(`mcr.microsoft.com/playwright:v1.64.1-noble` 다이제스트 고정, `--network host`, 러너의 node·uv·libpq 마운트): `pr:270~271`(받기를 설치와 겹침), `pr:291~292`. 편차가 커서 켜고 끈 실측은 생략, 다 켜고 한도 안(e2e 245초). 밤 e2e(`e2e-nightly.yml`)는 브라우저 캐시 그대로 |
| D10 e2e 조각은 쓰는 앱만 굽고 띄움 | 해당 없음 | (a) e2e 는 한 묶음이고 앱 한 벌(백엔드 + 프런트 + 서버 멈춤 스택)을 모든 칸이 같이 쓴다. 조각이 없다(쪼개기 금지) |
| D11 두 번 패스 e2e | 해당 없음 | (c) 대표 결정(D11) |

## E. 시험 한도
| ID | 상태 | 근거·까닭 |
|---|---|---|
| E1 pytest-timeout·시험 마감 | 씀 | `backend/pyproject.toml` `timeout = 10`(pytest-timeout). vitest 는 기본 5초(`testTimeout` 미설정)가 이미 건다 |
| E2 `--assert=plain` + 무작위 순서 | 씀 | `pr:163` `pytest -q --assert=plain --random-order`(백엔드 한 잡이라 한 칸, 시드는 로그 머리) |
| E3 junit 요약 | 씀 | `pytest --junitxml` → `scripts/ci/junit_report.py`(`pr:165`) 단계 요약 |
| E4 잡 한도 lint | 씀 | `scripts/ci/check_timeouts.py`(+ 시험), deploy-test 잡이 돈다(`pr:89~90`). 기존 `scripts/ci/nightly-timeout.py` 는 밤 잡 전용으로 남는다 |
| E5 잡 `timeout-minutes: 3` | 씀 | 모든 잡에 한도. 3분을 넘는 예외는 `check_timeouts.py` 의 `EXCEPTIONS` 에만: e2e 6분(대표 결정), 밤 e2e 4분, 이미지 굽기 25분 |

## F. 잡 구조·건너뛰기
| ID | 상태 | 근거·까닭 |
|---|---|---|
| F1 계획 잡 | 씀 | `pr:29~48` `plan`(`scripts/ci/docs_only.py`) |
| F2 초안 PR 가벼운 칸 | 씀 | `pr:37` `light`, `pr:167~` 바뀐 부분 시험(`scripts/ci/changed_tests.py`), e2e 건너뜀 |
| F3 결과 잡 `pr-check` | 씀 | `pr:382~`(`if: always()`, 건너뜀·취소를 통과로 세지 않음) |
| F4 잡마다 뒤따르는 취소 잡 | 씀 | `pr:302~` `cancel-on-<잡>`(`always() && needs.X.result == 'failure' && pull_request`) |
| F5 계획·취소 잡을 가벼운 러너로 | 씀 | 취소 잡 6개를 `ubuntu-slim` 으로. plan 은 `git diff`·python 이 필요하고 `pr-check` 결과 잡은 checkout·jq 를 써서 일반 러너를 그대로 둔다 |
| F6 split-lint | 씀 | `scripts/ci/split-lint.py`, `pr:94` |
| F7 migrate-guard | 씀 | `pr:50~71`, `scripts/ci/migrate-guard.{sh,py}` |
| F8 병합 대기열 | 해당 없음 | (c) 대표 결정(F8) |
| F9 workflow-lint(actionlint) | 씀 | `scripts/ci/actionlint.sh`(고정 판·체크섬), deploy-test 잡 `pr:92`, 로컬 `.githooks/pre-commit`(`git config core.hooksPath .githooks`) |
| F10 `exp/` 갈래 차단 | 씀 | `pr:61~70` |
| F11 통과 증거 artifact | 씀 | `pr:400~` `pr-check-passed-<tree>` |
| F12 쪼개기 예외 | 해당 없음 | (c) 대표 결정(F12) |
| F13 CI 셸 스크립트 시험 | 씀 | `scripts/ci/*_test.{sh,py}`(promote·overlap·pinned-images·nightly-timeout 등)를 deploy-test 잡이 망 없이 돈다 |
| F14 PR 별 concurrency cancel-in-progress | 씀 | `pr:23~26` `group: pr-check-<PR 번호>`, `cancel-in-progress: true` |
| F15 액션 SHA 고정·최소 권한 | 씀 | 모든 `uses` 는 SHA 고정, 잡 `permissions: contents: read`, 모든 checkout 에 `persist-credentials: false`(승격 잡만 push 때문에 켜 둠) |
| F16 생성 API 드리프트 잡 | 해당 없음 | (a) 생성된 API 클라이언트가 없다: openapi·orval 같은 생성 도구가 package.json 에 없다 |

## G. 배포 재시험
| ID | 상태 | 근거·까닭 |
|---|---|---|
| G1 release 에서 같은 tree 면 검사 건너뜀 | 씀 | `release.yml:28~49` `tested` → `check` |
| G2 승격 `concurrency: production-branch` | 씀 | `release.yml` promote 잡 `concurrency` |
| G3 release 는 검사 ∥ 이미지 → fast-forward 승격 | 씀 | `release.yml` `check`·`image` 병렬 → `promote`(`scripts/ci/promote.sh ff`) |
| G4 release 는 검사 없이 이미지·승격만 | 해당 없음 | (c) 대표 결정(G4) |
| G5 승격에서 늦게 끝난 옛 실행 건너뜀 | 씀 | `scripts/ci/promote.sh:49~65`: production 이 이미 그 sha 이후면 건너뛴다(`promote_test.sh` 가 시험) |

## 정본에 없는데 이 저장소가 쓰는 기법
- 문서만 바뀐 PR 은 backend·frontend·admin·e2e 를 건너뜀(`plan` 의 `docs_only`, `scripts/ci/docs_only.py` — 시험·빌드가 md 를 읽으면 `READ_BY_CHECKS` 에 더함). 정본 F1 의 한 갈래지만 기준이 이 저장소 고유.
- 초안 PR 은 바뀐 부분만 시험(`scripts/ci/changed_tests.py`, `vitest --changed`).
- 시험 한도 환경변수·고정 대기 금지 린트(C1·A8 의 저장소 판): `DAYPAGE_TEST_CPU_LIMIT`.
- 밤 e2e 가 잡 한도 전에 실패로 끝나는지 검사(`scripts/ci/nightly-timeout.py`, #458) — `cancelled` 로 끝나면 알림이 안 도는 것을 막는다. 실패 알림 이슈 자동 생성.
- 배포 스크립트 시험(`deploy/deploy_test.sh`), 승격 스크립트 시험(`promote_test.sh`), 이미지 digest 고정 검사.
- 잡 하나가 실패하면 실행 전체 취소(F4) + PR 에서만, release 가 부른 실행은 취소하지 않음.
- 스크립트 단위 시험을 deploy-test 잡 하나에 모음(각 `*_test.py|sh`).
