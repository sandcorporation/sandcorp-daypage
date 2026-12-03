# e2e 시험 줄이기(#437) — 옮기거나 묶은 단언의 대응표

단언은 지우지 않는다. 옛 칸(`staging` e5f52bf 의 파일:줄)에서 새 칸으로 간 것을 적는다.

## 1. vitest·pytest 로 옮김 (e2e 파일을 걷어냄)

| 옛 e2e | 단언 | 새 시험 |
|---|---|---|
| `membermemo.desktop.spec.ts:5` | 주인이 칸에 쓰고 Enter → 「메모 저장」 알림 | #454 로 기능 걷힘(주인 참여자 메모 #435 를 걷어 단언도 사라진다) |
| 〃 | 창을 닫았다 다시 열어도(새로고침) 쓴 글이 남는다 | #454 로 기능 걷힘 |
| 〃 | 참여자 화면에는 메모 칸·메모 글이 없다 | #454 로 기능 걷힘 |
| `focusfirst.desktop.spec.ts:5` | 내보낸 뒤 Enter 를 더 눌러도 둘째 사람은 그대로(초점은 목록 제목) | `src/note/MemberList.test.tsx:131` |
| `focusfirst.desktop.spec.ts:25` | 새 페이지 시각 창은 열리면 시각 선택 칸에 초점 | `src/note/SealHourControl.test.tsx:44` |
| 〃 | 건의 창은 열리면 「건의 내용」 칸에 초점 | `src/suggest/SuggestButton.test.tsx:87`(새로 씀) |

## 2. 같은 흐름의 되풀이를 한 폭에서만 (단언은 남은 폭의 칸이 그대로 가진다)

빠진 22칸마다 「배치 단언 없음」 근거를 한 줄씩 적는다(어느 단언이 글·URL·이벤트만 보는지). 칸 수는 reconnect 5 + leavehistory 12 + bfcache 1 + backguard 4 = 22 이다(대장 전언의 24 와 2 차이는 표에서 직접 센 값으로 바로잡는다).

| 옛 e2e | 빠진 칸 | 근거: 이 칸의 단언이 보는 것 |
|---|---|---|
| `reconnect.desktop.spec.ts:209` #312 390 판 | 1번째 | `.toast` 글(`toHaveText`)과 서식 단추 `aria-pressed` 만 본다. `boundingBox` 는 글 상자를 만들 클릭 좌표용이라 배치 단언이 아니다 → 1280 1번째 칸이 같은 단언 |
| `reconnect.desktop.spec.ts:209` #312 390 판 | 2번째 | `.toast` 글(`toHaveText`)과 서식 단추 `aria-pressed` 만 본다. `boundingBox` 는 글 상자를 만들 클릭 좌표용이라 배치 단언이 아니다 → 1280 2번째 칸이 같은 단언 |
| `reconnect.desktop.spec.ts:209` #312 390 판 | 3번째 | `.toast` 글(`toHaveText`)과 서식 단추 `aria-pressed` 만 본다. `boundingBox` 는 글 상자를 만들 클릭 좌표용이라 배치 단언이 아니다 → 1280 3번째 칸이 같은 단언 |
| `reconnect.desktop.spec.ts:209` #312 390 판 | 4번째 | `.toast` 글(`toHaveText`)과 서식 단추 `aria-pressed` 만 본다. `boundingBox` 는 글 상자를 만들 클릭 좌표용이라 배치 단언이 아니다 → 1280 4번째 칸이 같은 단언 |
| `reconnect.desktop.spec.ts:209` #312 390 판 | 5번째 | `.toast` 글(`toHaveText`)과 서식 단추 `aria-pressed` 만 본다. `boundingBox` 는 글 상자를 만들 클릭 좌표용이라 배치 단언이 아니다 → 1280 5번째 칸이 같은 단언 |
| `leavehistory.spec.ts:16-90` 390 판 | 앞 앱 안 화면 × 떠나기 × 뒤로 | `toHaveURL('about:blank')`·브라우저 대화상자 목록(`browserDialogs`)이 빈지만 본다 — 글이 아니라 history·이벤트 상태(`getBoundingClientRect`·`boundingBox` 단언 없음) → 1280 의 같은 칸이 같은 단언 |
| `leavehistory.spec.ts:16-90` 390 판 | 앞 앱 안 화면 × 떠나기 × 앞으로 | `toHaveURL`·우리 창 `toHaveCount(0)`·`asksOnUnload`(beforeunload 이벤트 반환)·연결 알약 글만 본다 — 글이 아니라 history·이벤트 상태(`getBoundingClientRect`·`boundingBox` 단언 없음) → 1280 의 같은 칸이 같은 단언 |
| `leavehistory.spec.ts:16-90` 390 판 | 앞 앱 안 화면 × 떠나기 × 새로고침 | `toHaveURL`·`asksOnUnload`·`browserDialogs` 만 본다 — 글이 아니라 history·이벤트 상태(`getBoundingClientRect`·`boundingBox` 단언 없음) → 1280 의 같은 칸이 같은 단언 |
| `leavehistory.spec.ts:16-90` 390 판 | 앞 앱 안 화면 × 머무르기 × 뒤로 | 우리 창 `toBeVisible`·`toHaveURL`·`asksOnUnload` 만 본다 — 글이 아니라 history·이벤트 상태(`getBoundingClientRect`·`boundingBox` 단언 없음) → 1280 의 같은 칸이 같은 단언 |
| `leavehistory.spec.ts:16-90` 390 판 | 앞 앱 안 화면 × 머무르기 × 앞으로 | `toHaveURL`·우리 창 `toHaveCount(0)`·`asksOnUnload` 만 본다 — 글이 아니라 history·이벤트 상태(`getBoundingClientRect`·`boundingBox` 단언 없음) → 1280 의 같은 칸이 같은 단언 |
| `leavehistory.spec.ts:16-90` 390 판 | 앞 앱 안 화면 × 머무르기 × 새로고침 | 브라우저 beforeunload 대화상자 종류·`toHaveURL`·우리 창 `toHaveCount(0)` 만 본다 — 글이 아니라 history·이벤트 상태(`getBoundingClientRect`·`boundingBox` 단언 없음) → 1280 의 같은 칸이 같은 단언 |
| `leavehistory.spec.ts:16-90` 390 판 | 앞 다른 문서 × 떠나기 × 뒤로 | `toHaveURL('about:blank')`·브라우저 대화상자 목록(`browserDialogs`)이 빈지만 본다 — 글이 아니라 history·이벤트 상태(`getBoundingClientRect`·`boundingBox` 단언 없음) → 1280 의 같은 칸이 같은 단언 |
| `leavehistory.spec.ts:16-90` 390 판 | 앞 다른 문서 × 떠나기 × 앞으로 | `toHaveURL`·우리 창 `toHaveCount(0)`·`asksOnUnload`(beforeunload 이벤트 반환)·연결 알약 글만 본다 — 글이 아니라 history·이벤트 상태(`getBoundingClientRect`·`boundingBox` 단언 없음) → 1280 의 같은 칸이 같은 단언 |
| `leavehistory.spec.ts:16-90` 390 판 | 앞 다른 문서 × 떠나기 × 새로고침 | `toHaveURL`·`asksOnUnload`·`browserDialogs` 만 본다 — 글이 아니라 history·이벤트 상태(`getBoundingClientRect`·`boundingBox` 단언 없음) → 1280 의 같은 칸이 같은 단언 |
| `leavehistory.spec.ts:16-90` 390 판 | 앞 다른 문서 × 머무르기 × 뒤로 | 우리 창 `toBeVisible`·`toHaveURL`·`asksOnUnload` 만 본다 — 글이 아니라 history·이벤트 상태(`getBoundingClientRect`·`boundingBox` 단언 없음) → 1280 의 같은 칸이 같은 단언 |
| `leavehistory.spec.ts:16-90` 390 판 | 앞 다른 문서 × 머무르기 × 앞으로 | `toHaveURL`·우리 창 `toHaveCount(0)`·`asksOnUnload` 만 본다 — 글이 아니라 history·이벤트 상태(`getBoundingClientRect`·`boundingBox` 단언 없음) → 1280 의 같은 칸이 같은 단언 |
| `leavehistory.spec.ts:16-90` 390 판 | 앞 다른 문서 × 머무르기 × 새로고침 | 브라우저 beforeunload 대화상자 종류·`toHaveURL`·우리 창 `toHaveCount(0)` 만 본다 — 글이 아니라 history·이벤트 상태(`getBoundingClientRect`·`boundingBox` 단언 없음) → 1280 의 같은 칸이 같은 단언 |
| `leavehistory-bfcache.spec.ts:14` #426 1280 판 | 앞 다른 문서 × 떠나기 × bfcache 복귀 | 연결 알약 글(`toContainText`)·우리 창 `toBeVisible`·`toHaveURL` 만 본다(배치 단언 없음) → 390 칸이 같은 단언 |
| `backguard.spec.ts:9-12` #416 390 판 | — | 창 `toBeVisible` 뒤 `toHaveURL`(뒤로 한 번에 앞 화면) 만 본다. `boundingBox` 는 획 긋는 좌표용이라 배치 단언 없음 → 1280 판(`backguard.desktop.spec.ts:7-10`)이 같은 단언 |
| `backguard.spec.ts:9-12` #417 390 판 | — | 창 `toBeVisible`·뒤로 두 번 뒤 `toHaveURL` 만 본다. `boundingBox` 는 획 긋는 좌표용이라 배치 단언 없음 → 1280 판(`backguard.desktop.spec.ts:7-10`)이 같은 단언 |
| `backguard.spec.ts:9-12` #418 390 판 | — | `toHaveURL`(첫 화면 제목 `toBeVisible`) 만 본다. `boundingBox` 는 획 긋는 좌표용이라 배치 단언 없음 → 1280 판(`backguard.desktop.spec.ts:7-10`)이 같은 단언 |
| `backguard.spec.ts:9-12` #424 390 판 | — | `toHaveURL`·창 `toHaveCount(0)` 만 본다. `boundingBox` 는 획 긋는 좌표용이라 배치 단언 없음 → 1280 판(`backguard.desktop.spec.ts:7-10`)이 같은 단언 |

## 3. 같은 준비의 칸을 한 시험으로 묶음 (단언은 그대로, 준비·크기만 되풀이 줄임)

크기를 바꿔 가며 보는 칸은 `helpers.ts` 의 `eachSize`(첫 크기에서 노트를 열고 다음 크기부터는 같은 노트를 저장소를 비우고 그 크기로 다시 읽는다)로 묶었다. 집중 모드는 전체 화면이라 크기를 바꾸기 전에 빠져나온다. 시험 하나 3초 한도 때문에 한 시험에 두세 크기씩 묶는다.

| 옛 e2e (`toolbarfit.desktop.spec.ts`) | 새 칸 |
|---|---|
| `:51-53` #207 크기 3 × 도구 2 = 6칸 | 도구 2칸(칸마다 크기 3을 차례로) |
| `:104-113` #214 크기 7칸 | 3·3·1 크기씩 3칸 |
| `:132-136` #214 집중 모드 2칸 | 1칸(390·768 차례로) |
| `:168-177` #216 모드 2 × 막대 자리 2 × 크기 5 = 20칸 | 모드 × 자리마다 크기 3+2 = 8칸 |
| `:201-207` #218 접속자 4칸 | 크기 둘씩 2칸 |
| `:255-263` #218 모드·막대 자리 6 × 크기 4 = 24칸 | 자리마다 크기 둘씩 12칸 |

| 옛 e2e (`formatbar.desktop.spec.ts`) | 새 칸 |
|---|---|
| #299 `:318`(닿을 수 있다) + `:335`(글꼴 목록) 크기 3 × 막대 자리 2 = 12칸 | 두 단언을 한 칸으로 6칸 |

## 3-1. staging 합침(#451·#452·#454)에서 맞춘 것

- `memberkick-touch.spec.ts`(#451, 390 터치): 폭 390 은 PR 검사 크기(360·768·1280·iPad) 밖이라 `@nightly` 로 단다(MATRIX-CUT.md A, 0.5초). 단언은 그대로.
- `textpeek.spec.ts`(#452, 360): PR 폭이라 PR 검사에 남기고 `test` 만 `./fixtures` 에서 가져온다.
- 주인 참여자 메모(#435)는 #454 로 걷혀 membermemo 시험은 되살리지 않는다(1절 첫 세 줄).

## 4. 남긴 것

화면 배치(`getBoundingClientRect`·`elementFromPoint`)·펜·터치·키보드 흐름·끊김은 jsdom 이 배치를 계산하지 못하거나 실제 입력이 필요해 e2e 에 남는다. 나머지 매트릭스(#291 4칸, #294 9칸, #299 보기 돌리기 24칸 등)는 칸마다 기기 배율·터치 설정(문맥 옵션)이나 칸이 만든 글 상자(서버에 남는다)가 달라 묶지 못했다.

## 5. 문맥 재사용(`E2E_REUSE=1`)에서 뺀 파일 (`e2e/reuse.ts`)

문맥을 이어 쓰는 장치는 `playwright.config.ts` 의 `reuseContext` 와 `e2e/fixtures.ts` 의 자동 고정 장치다. 칸 사이에 Playwright 가 되돌리지 못하는 것에 기대는 파일은 새 문맥(`ipad-fresh`·`desktop-fresh` 프로젝트)으로 돈다. 칸 단위가 아니라 파일 단위로 뺐고, 서버를 끊는 `*.serial.spec.ts` 는 처음부터 별도 프로젝트다.

| 파일 | 칸 | 뺀 이유 |
|---|---:|---|
| `leavehistory.spec.ts` | 24 | 뒤로·앞으로(이동 기록)는 되돌릴 수 없다: 앞 칸의 항목이 「뒤로 한 번」 아래 남아 도착한 곳이 달라진다 |
| `leavehistory-bfcache.spec.ts` | 1 | 이동 기록·bfcache. 전체 Chromium 을 따로 띄운다 |
| `backguard.spec.ts`·`backguard.desktop.spec.ts` | 2·6 | 뒤로를 눌러 묻는 창을 본다(이동 기록) |
| `leftunsent.desktop.spec.ts` | 4 | 뒤로·앞으로와 끊긴 소켓(`routeWebSocket`) |
| `reconnect.desktop.spec.ts` | 17 | 가짜 시계·끊긴 소켓·떠남 확인(beforeunload)을 쥔 채 끝난다. 다음 칸의 about:blank 이동이 막혀 앞 칸 주소가 남았다(#312 1번째가 격리 검사에 걸렸다) |
| `landing-sheet.spec.ts` | 4 | 렌더러에 남는 웹 글꼴 캐시: 글꼴이 바로 있어 줄바꿈이 새 문맥과 달라졌다(#423 390 이 `[1,2,1]` 대신 `[1,1,1,1]`) |

그 밖의 spec(`members`·`sealhour`·`people`·`formatbar` 처럼 칸 안에서 `browser.newContext()` 로 다른 사람 문맥을 따로 여는 파일 포함)은 재사용 문맥을 쓴다. 칸이 직접 여는 문맥은 칸이 닫는다. 재사용 문맥에서 되돌리는 것: Playwright 가 쿠키·캐시·localStorage·IndexedDB·service worker·추가 탭·route·바인딩·초기화 스크립트·뷰포트·에뮬레이션을, `fixtures.ts` 가 꺼진 망·추가 헤더·권한·위치·`window.name`·sessionStorage·Cache API·OPFS·전체 화면·떠남 확인을 되돌린다. 되돌릴 수 없는 것은 이동 기록·렌더러 글꼴 캐시이며 위 표의 파일이 그 때문에 빠졌다.

격리 깨짐 검사: `e2e/isolation*.spec.ts` 의 짝 칸(앞 칸이 위 목록을 모두 남기고, 다음 칸이 하나도 안 보임을 단언)과, 모든 칸 시작에서 도는 `fixtures.ts` 의 자동 검사(쿠키·탭 수·주소·`window.name`)가 같이 지킨다. 되돌리기를 끈 채 돌리면 짝 칸이 실패하는 것(끊긴 망)을 확인했다.

## 6. 측정: 문맥 재사용과 gpu 인자 (로컬 일꾼 1, 맥, 다른 컨테이너가 도는 붐비는 기계)

**문맥 재사용은 로컬에서 이득이 없어 기본을 끈다**(`E2E_REUSE=1` 일 때만 켬). 같은 묶음(98칸)을 끈 것(A)·켠 것(B)으로 번갈아 3번 쟀다.

| | 본문 초 | 실행 전체 초 | CPU 초(합) | 그중 chrome |
|---|---|---|---|---|
| A 끔 ×3 | 52.7 · 52.8 · 54.6 | 58.2 · 57.7 · 60.2 | 52.5 · 49.4 · 50.8 | 40.8 · 38.3 · 39.2 |
| B 켬 ×3 | 50.5 · 51.9 · 57.1 | 55.7 · 57.1 · 62.9 | 61.4 · 61.1 · 66.3 | 50.2 · 50.1 · 53.6 |

칸 하나의 노트 열기는 새 문맥 약 215ms, 재사용 약 180ms 로 35ms 가 줄지만, 문맥을 되돌리는 일(캐시·저장소 비우기)이 CPU 를 그 이상으로 쓴다. 전체(PR 칸 199)는 끔 152.8초, 켬 170.9초(순서 그대로)·160.5초(`--shuffle=437`)였다. 켠 두 번 모두 격리 짝 칸 8개가 통과했고 실패 칸은 켜기 전과 같은 칸뿐이다(맥 키 동작 칸·eraser #344·offlinepill #443-16·sealhour #288·붐빌 때 layers #66). 리눅스 CI 에서 같은지는 `E2E_REUSE=1` 측정 PR 로 본다.

**gpu 인자**: 묶음 98칸을 인자마다 한 번씩(C0→C5, 이어 C5→C0 거꾸로), CPU 초(합):

| 인자 | 1회전 CPU | 1회전 본문 초 | 2회전 CPU(기계 붐빔) |
|---|---:|---:|---:|
| 없음(C0) | 62.1 | 51.9 | 65.4 |
| `--in-process-gpu`(C1) | 60.6 | 52.7 | 67.5 |
| `--disable-gpu-compositing`(C2) | 61.5 | 52.3 | 70.3 |
| `--use-gl=swiftshader`(C3) | 60.5 | 50.5 | 74.5 (1칸 실패) |
| `--disable-gpu`(C4) | 59.9 | 50.5 | 79.3 |
| `--use-angle=swiftshader --in-process-gpu`(C5) | **426.1** | 87.2 | 421.3 |

기계가 덜 붐빌 때 PR 묶음 59칸으로 C0→C4→C2→C3 를 두 번 번갈아(A B C D A B C D) 다시 쟀다: CPU 초 C0 35.5·35.2, C4 35.4·35.5, C2 35.8·35.2, C3 35.1·35.3(chrome 26.9~27.4), 본문 초 C0 38.0·39.3, C4 38.5·39.8, C2 38.7·39.7, C3 39.1·39.5. **차이가 흔들림(±0.5초) 안이라 어느 인자도 넣지 않는다**(`playwright.config.ts` 의 `GPU_ARGS` 는 빈 채). C5(소프트웨어 GL 강제)는 CPU 를 7배 쓰므로 버렸다. 배치·캔버스 단언이 달라지는 인자는 어느 것도 보지 못했다(실패 수 전부 같음). CI 에서 달라질 수 있어 `E2E_CHROMIUM_ARGS="--disable-gpu"` 처럼 환경 변수로 바꿀 수 있다(빈 문자열이면 인자 없음).
