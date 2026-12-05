## Git

이슈·명세·브랜치·커밋·PR 규칙은 project-bootstrap references/6-git-conventions.md 를 따른다.

예외:
- staging 리뷰 순환: 티켓 커밋을 사슬 브랜치 `staging` 에 push 하고 도중 PR 은 열지 않는다. `staging` 으로 가는 PR 은 CI 가 없고, `staging` push 는 e2e·migrate-guard 를 건너뛴다.
- staging 병합 PR 의 Closes 는 이슈를 닫지 않으니 staging → main PR 본문에 Closes 를 모은다.
- main 병합은 곧 운영 배포다(release.yml → `production` → Jenkins).
- dependabot PR 의 브랜치·제목·본문은 도구 기본값 그대로 둔다.

## Agent skills

### Issue tracker

GitHub Issues(sandcorporation/sandcorp-daypage)에서 `gh` CLI로 관리. See `docs/agents/issue-tracker.md`.

### Triage labels

기본 라벨 5종(`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) 그대로 사용. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: 루트 `CONTEXT.md` + `docs/adr/`. See `docs/agents/domain.md`.

### Suggestion automation

새 건의는 둘째 알림 목적지(#155) 웹훅으로 조율 담당에게 바로 오고, 담당이 `scripts/suggestions.sh list`로 전문을 읽어 분류·처리한 뒤 `status`로 상태를 바꾼다. 매분 자동화는 꺼 두었다(다시 켜기 전에 `mark`로 처리한 건의를 거른다). See `docs/agents/suggestion-automation.md`.

### 메트릭 스니펫

`frontend/index.html` head 끝의 메트릭 스크립트는 빌드 env `VITE_METRICS_SNIPPET_URL`이 비어 있지 않을 때만 들어간다(`frontend/metricsSnippet.ts`, 비면 태그 없음; admin에는 없음). 운영은 워크스페이스 `.env` → compose `web-dist` 환경변수 → 배포 때 `deploy/publish-static.sh`가 `index.html`에 넣는다(이미지를 oracle 밖에서 굽기 때문에 빌드 인자가 아니다, #99, `docs/ops/offhost-build.md`).

### 배포 이미지

main 병합 뒤 GitHub Actions `.github/workflows/release.yml`이 `pr-check.yml`(workflow_call)로 검사하는 동안 병렬로 `image.yml`(`ubuntu-24.04-arm` matrix)이 이미지 둘(`daypage-backend`·`daypage-web-dist`, 태그 커밋 sha 40자)을 굽고 ghcr에 올림 → 둘 다 초록이면 `scripts/ci/promote.sh ff`로 `production` 브랜치를 그 sha로 fast-forward한다(#126). production 머리가 운영 버전이고 앞으로만 간다(강제 push·삭제 금지, 손으로 push하지 않는다). Jenkins(`sandcorp-daypage`, 공용 라이브러리 `sandcorp` sandcorporation/jenkins-shared `sandcorpDeploy(deployFrom: 'production')`; `Jenkinsfile`은 이 저장소 값만 넘기는 호출 하나)는 production push만 보고 굽지도 검사하지도 않는다: production이 직전 성공 배포 뒤로 안 움직였으면 `NOT_BUILT`, 아니면 ghcr에 그 sha 이미지가 있는지(상한 5분) 본 뒤 oracle이 pull해 `deploy/deploy.sh`(무중단 순서)만 돌린다. 실패하면 직전 성공 sha 이미지로 같은 스크립트를 `SANDCORP_ROLLBACK=1`(migrate 건너뜀)로 다시 돌려 무중단으로 되돌린다 — 이 순서를 바꾸면 `bash deploy/deploy_test.sh`를 같이 고친다. 이미지를 더하면 `image.yml` matrix와 Jenkinsfile의 배포 이미지 목록을 같이 갱신한다. 되돌리기는 main revert PR(정석, 승격이 따라감)이나 급하면 Jenkins `ROLLBACK_SHA`; 파라미터·되돌리기는 `docs/ops/offhost-build.md`.

### PR 검사

PR을 열면 GitHub Actions 워크플로 `.github/workflows/pr-check.yml`(GitHub 호스팅 `ubuntu-latest`, `permissions: contents: read`, secrets 없음, 공식 액션 SHA 고정)이 PR head에 대해 `plan` 뒤에 job 여섯 개를 병렬로 돌린다(문서만 바뀐 PR 은 backend·frontend·admin·e2e 를 건너뛴다, 「문서」 정의는 `scripts/ci/docs_only.py` — 시험·빌드가 md 를 읽게 하면 거기 `READ_BY_CHECKS` 에 더한다, #479): `migrate-guard`(파괴적 migrate 검사), `deploy-test`(`deploy/deploy_test.sh`, 시험 쪼개기 검사 `scripts/ci/split-lint.py` — CI 시험 일꾼은 1), `backend`(postgres·redis service container로 ruff·pytest), `frontend`(lint·typecheck·vitest), `admin`(typecheck·vitest), `e2e`(postgres·redis service container로 Playwright `pnpm e2e`, 폭 360·768·1280·iPad 칸만 — 나머지 폭·기기 칸은 `@nightly` 태그로 main 에서 매일 밤 도는 `e2e-nightly.yml` 이 `pnpm e2e:nightly` 로 돈다(#437), 실패하면 trace·스크린샷을 artifact `e2e-results`로 올린다). 초안 PR 은 가벼운 칸만(린트·타입·바뀐 부분 시험, e2e 건너뜀) 돌고 `gh pr ready` 에서 전체가 돈다. PR 에서 잡 하나가 실패하면 잡마다 뒤따르는 `cancel-on-<잡>` 잡(`needs: <잡>`, `if: failure() && github.event_name == 'pull_request'`, `gh run cancel`, 잡 permissions `actions: write`, 결과 잡 needs 에는 없음, #490·#494)이 실행을 취소하고, 결과는 `pr-check` 잡이 모은다(#484). CI 의 시험 PostgreSQL 은 `scripts/ci/test-db.sh`(tmpfs·fsync 끔)가 띄운다. 내용은 PR 검사 기준이며(deploy-test 잡은 승격 스크립트 시험 `scripts/ci/promote_test.sh`도 돈다), e2e 말고는 한 번에 약 1분 걸린다. main push에서는 `release.yml`이 같은 워크플로를 workflow_call로 불러 통과해야 승격으로 간다. 단 main 의 git tree 가 전체를 통과한 PR 실행의 것과 같으면 건너뛴다(`scripts/ci/tested_tree.py`, #484)(이때 migrate-guard는 건너뛴다). staging push 에서도 같은 워크플로가 돈다(e2e·migrate-guard 는 건너뛴다 — `if: github.ref != 'refs/heads/staging'`, 사슬 갈래 push 는 돌리지 않는다). 공개 저장소이므로 워크플로에 `pull_request_target`·self-hosted 실행기·secrets를 넣지 않는다. 시험이 실패하면 그 시험만 좁혀(`-k`, 파일 지정, vitest 파일 지정) 다시 돌린다. 시험 묶음 전체(`make check`·`make test` 전체·`scripts/ci/check.sh`)는 로컬에서 돌리지 않는다. 로컬에서는 바꾼 부분과 관련된 시험·lint·typecheck만 돌리고, PR을 열어 `wait-ci.py <PR>`(check-run을 본다)로 결과를 기다린다. 빨강이면 `gh run view <run id> --log-failed`로 실패 줄을 읽고, 실패한 시험만 로컬에서 좁혀 고친 뒤 다시 push한다(작업자가 시험 하나 실패에 전체 묶음을 다시 돌려 시간을 썼다, 2026-11-02 대표 지적). 작업자는 `wait-ci.py <PR>`가 SUCCESS일 때만 병합한다(main 직접 push 금지. main 룰셋 「main: PR 검사 통과 필수」가 삭제·강제 push 를 막고 `admin`·`backend`·`deploy-test`·`frontend`·`migrate-guard` 를 요구한다. `e2e` 는 필수 검사가 아니라서 이 규칙과 main push의 release 검사가 지킨다). migrate는 옛 백엔드가 도는 동안 돌고 롤백은 migrate를 되돌리지 않으므로, 지우기·이름 바꾸기·null 불가 전환·`db_default` 없는 null 불가 새 열은 PR 검사가 막는다 — expand/contract 두 배포로 나누고 contract 쪽 파일에 `# sandcorp: destructive-ok — <이유>`(jenkins-shared README 「파괴적 migrate 검사」). `exp/`로 시작하는 갈래에서 낸 PR은 `migrate-guard` 잡 첫 단계가 실패시킨다(실험용 갈래는 병합하지 않는다 — 운영에 들일 거면 평소 갈래에서 PR을 다시 낸다). 검사 스크립트 `scripts/ci/migrate-guard.{sh,py}`는 jenkins-shared(비공개) `resources/sandcorp/`의 복사본이니 원본이 바뀌면 같이 고친다.

### 시험 시간 한도

새 시험은 test-speed-budget 스킬 「시험 짜는 법」을 따른다: 단위는 DB·네트워크·sleep 없이, DB 는 꼭 필요한 시험만, 공용 데이터는 한 번만 만든다, e2e 는 핵심 흐름만.

CI 잡 한도(`timeout-minutes`)는 10분이다. 멈춘 잡만 끊는 안전선이며, 잡 시간으로 시험을 판정하거나 조이지 않는다(#504).

백엔드 pytest는 시험 하나의 본문 CPU(이 프로세스 + 자식, 벽시계 아님)가 **1.0초**를 넘고 통과하면 실패로 바꾼다(`backend/tests/conftest.py`). 목표는 0.5초다. 넘으면 한도를 올리지 말고 원인을 줄인다. 올리는 일은 저장소 주인이 정한다. 환경변수 `DAYPAGE_TEST_CPU_LIMIT`(초, 0이면 끔)으로 바꾼다. 느린 시험 찾기: `POSTGRES_DB=daypage_tb uv run pytest -q --junitxml=out.xml` 후 `python3 ~/.claude/skills/test-speed-budget/snippets/junit_slowest.py out.xml 20 0.5`(junit 속성 `cpu_seconds`). 시험 DB 이름을 따로 줘서 다른 작업과 겹치지 않게 한다(`test_<이름>`이 끝에 남으면 지운다 — 시험 하나가 연결을 쥐어 정리가 실패하는 경고가 있다). 백엔드 분포(273건, 5회): 0.5초 초과 0건, 최대 0.43초(첫 요청 URLconf 적재, 미리 읽어 두어 0.17초로 내림). 프론트 vitest는 한도를 정하지 않았다(CPU로 못 재고 벽시계가 붐비면 부푼다). 분포: 499건, 0.5초 초과 약 13건, 최대 약 1.1초(jsdom 화면 시험). PR 검사·배포 전 검사(`scripts/ci/check.sh`)가 같은 한도로 시험을 돌린다.

**시험에 고정 대기(`asyncio.sleep`·`time.sleep`·`setTimeout`)를 쓰지 않는다.** 기다릴 사건(`asyncio.Event`, timeout 있는 받기, `backend/tests/waiting.py`의 `until`, 프론트는 `vi.useFakeTimers`·`findBy*`)을 기다린다. 린트가 막는다: 백엔드 ruff `TID251`(`cd backend && uv run ruff check`, 설정은 `backend/pyproject.toml`의 banned-api, 정말 필요한 줄만 사유와 함께 `# noqa: TID251`), 프론트 oxlint `no-restricted-globals`·`no-restricted-properties`(`frontend/.oxlintrc.json`의 `*.test.ts(x)` 덮어쓰기, `pnpm lint`).

### 펜·터치 e2e

실기기 없이 iPad 프리셋 + CDP 펜·터치 입력으로 펜·손가락 경로를 Playwright로 덮는다. `cd frontend && pnpm e2e`(백엔드·프론트를 알아서 띄움, 시험 하나 3초 한도). 서버를 끊는 칸(`e2e/*.serial.spec.ts`)은 `serial` 프로젝트로 따로 띄운 백엔드(`e2e/stack.mjs`)의 postgres·redis 중계만 끊는다. 설명은 `frontend/README.md`의 「e2e」. PR 검사 `e2e` job과 main push의 release 검사가 e2e 전체를 돈다(배포 전 검사 `scripts/ci/check.sh`는 돌리지 않는다).
