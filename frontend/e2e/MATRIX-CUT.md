# PR 검사를 360·768·1280 + iPad 로 줄이기 (#437 2차)

처음에는 사전 정리(코드 변경 없음)로 썼고, 대표 결정으로 그대로 적용했다: 아래 「빠질 칸」은 지워지지 않고 `@nightly` 태그를 달아 main 에서 매일 밤 도는 `.github/workflows/e2e-nightly.yml` 로 옮겼다. 어느 칸이 밤 잡인지는 코드가 말한다: `grep -n "@nightly\|nightlyFor\|sizeGroups" frontend/e2e/*.spec.ts`(`e2e/nightly.ts`).

## 규칙과 측정

- 남는 폭: 360 · 768 · 1280, 그리고 폭을 따로 정하지 않고 프로젝트 기본 화면(iPad 834×1194, 데스크톱 1280×720)으로 도는 칸. 이 밖의 폭으로만 도는 칸을 「빠질 칸」으로 센다.
- 한 칸이 여러 폭을 차례로 도는 묶음 칸(`eachSize`, #437 1차)은 PR 폭 몫과 밤 폭 몫으로 갈라 두 칸이 된다(`sizeGroups`). 갈라지지 않은 것은 768·1024·1280 을 한 칸에서 도는 `home.spec.ts:120` 하나다(PR 폭이 들어 있어 통째로 PR 에 남긴다).
- 폭은 칸 제목과 보고서의 `viewport` 주석(`fixtures.ts` 가 칸 시작 화면 크기를 남긴다)으로 읽었다. 시간은 일꾼 1 로컬 한 번이다(맥, 붐비는 기계).

## 적용 결과 (로컬 일꾼 1, 칸 본문 합)

| | 칸 | 본문 초 | 통과 칸만 | 실패 칸(3초 한도에 걸린 것 포함) |
|---|---:|---:|---:|---|
| 2차 전 PR 검사 e2e | 353 | 247.1 | 201.4 (336칸) | 17칸 · 45.8초 |
| 2차 후 PR 검사 e2e | 191 | 152.8 | 132.5 (182칸) | 9칸 · 19.9초 |
| 밤 잡 e2e-nightly | 165 | 132.4 | 101.5 (154칸) | 11칸 · 31.0초 |

실패 칸은 맥에서만 나는 키 동작 14칸(#306·#322·#358 8칸·#325·sealboundary 2칸)과 3초 한도 근처의 흔들리는 칸(eraser #344·offlinepill #443-16·sealhour #288)이다. 전/후 같은 칸이 같이 실패하며, 리눅스 CI 에서는 맥 키 동작 칸이 통과한다.

## 빠질 칸 목록(파일:줄 · 칸 수 · 본문 초)

아래 표는 칸 제목의 폭으로 센 1차 목록(143칸·97.1초)이다. 적용에서는 제목에 폭이 없는 칸(`home.spec.ts:79`, `phone.spec.ts:34·47`, `textboxtouch.spec.ts:96` 4칸 등)도 시작 화면 크기로 가려 150칸을 옮겼고, 묶음 칸의 밤 폭 몫 15칸이 더해져 밤 잡은 165칸이다.

### A 폰 390 단독 — 60칸 · 31.7초

| 파일:줄 | 칸 | 초 | 폭 |
|---|---|---|---|
| `admin-fit.spec.ts:12` | 1 | 0.1 | 390 |
| `admin-fit.spec.ts:27` | 1 | 0.1 | 390 |
| `backguard.spec.ts:8` | 1 | 1.3 | 390 |
| `backguard.spec.ts:9` | 1 | 0.6 | 390 |
| `desktop.spec.ts:72` | 1 | 0.3 | 390 |
| `editfocus.desktop.spec.ts:122` | 1 | 0.8 | 390 |
| `editfocus.desktop.spec.ts:197` | 1 | 0.5 | 390 |
| `formatbar.desktop.spec.ts:132` | 3 | 1.6 | 390 |
| `formatbar.desktop.spec.ts:154` | 1 | 0.9 | 390 |
| `formatbar.desktop.spec.ts:204` | 1 | 3.1 | 390 |
| `formatbar.desktop.spec.ts:456` | 3 | 1.9 | 390 |
| `formatbar.desktop.spec.ts:67` | 1 | 0.6 | 390 |
| `home.spec.ts:27` | 1 | 0.4 | 390 |
| `home.spec.ts:58` | 1 | 0.4 | 390 |
| `home.spec.ts:99` | 1 | 0.5 | 390 |
| `landing-sheet.spec.ts:7` | 1 | 0.2 | 390 |
| `landing.spec.ts:16` | 1 | 0.3 | 390 |
| `landing.spec.ts:6` | 1 | 0.2 | 390 |
| `leavehistory-bfcache.spec.ts:19` | 1 | 1.0 | 390 |
| `leavehistory.spec.ts:38` | 1 | 0.4 | 390 |
| `leavehistory.spec.ts:45` | 1 | 0.5 | 390 |
| `leavehistory.spec.ts:58` | 1 | 0.4 | 390 |
| `leavehistory.spec.ts:75` | 1 | 0.4 | 390 |
| `leavehistory.spec.ts:83` | 1 | 0.4 | 390 |
| `leavehistory.spec.ts:91` | 1 | 0.4 | 390 |
| `longpress.spec.ts:21` | 1 | 1.1 | 390 |
| `longpress.spec.ts:7` | 1 | 1.1 | 390 |
| `offlinepill.spec.ts:28` | 1 | 0.3 | 390 |
| `offlinepill.spec.ts:51` | 1 | 0.4 | 390 |
| `offlinepill.spec.ts:69` | 1 | 0.4 | 390 |
| `offlinepill.spec.ts:7` | 1 | 0.4 | 390 |
| `people.desktop.spec.ts:108` | 1 | 0.3 | 390 |
| `people.desktop.spec.ts:154` | 1 | 0.4 | 390 |
| `people.desktop.spec.ts:24` | 1 | 0.4 | 390 |
| `phone.spec.ts:103` | 2 | 0.6 | 390 |
| `phone.spec.ts:70` | 1 | 0.4 | 390 |
| `phoneheader.spec.ts:9` | 1 | 0.3 | 390 |
| `textboxedge.spec.ts:9` | 1 | 0.3 | 390 |
| `textboxhandle.spec.ts:9` | 2 | 0.8 | 390 |
| `textboxneighbor.spec.ts:10` | 2 | 1.0 | 390 |
| `textboxneighbor.spec.ts:21` | 4 | 1.9 | 390 |
| `textboxneighbor.spec.ts:30` | 1 | 0.5 | 390 |
| `textboxread.spec.ts:11` | 1 | 0.4 | 390 |
| `textboxtouch.spec.ts:42` | 1 | 0.4 | 390 |
| `toolbarfit.desktop.spec.ts:119` | 1 | 0.4 | 390 |
| `toolbarsnap.spec.ts:34` | 1 | 0.9 | 390 |
| `toolbarsnap.spec.ts:9` | 1 | 0.3 | 390 |
| `undo.desktop.spec.ts:86` | 1 | 0.6 | 390 |
| `whoami.spec.ts:8` | 1 | 0.3 | 390 |
| `memberkick-touch.spec.ts:5` (#451, staging 합침) | 1 | 0.5 | 390 |

### B 낮은 화면·가로(844·667·640·740·760·800) — 51칸 · 30.4초

| 파일:줄 | 칸 | 초 | 폭 |
|---|---|---|---|
| `formatbar.desktop.spec.ts:297` | 6 | 2.9 | 640·667·844 |
| `formatbar.desktop.spec.ts:332` | 24 | 14.7 | 640·667·844 |
| `formatbar.desktop.spec.ts:393` | 1 | 0.4 | 844 |
| `formatbar.desktop.spec.ts:415` | 1 | 0.5 | 844 |
| `formatbar.desktop.spec.ts:427` | 1 | 0.8 | 844 |
| `formatbar.desktop.spec.ts:441` | 1 | 0.4 | 844 |
| `formatbar.desktop.spec.ts:481` | 3 | 1.8 | 390·844 |
| `formatbar.desktop.spec.ts:510` | 4 | 1.7 | 844 |
| `formatbar.desktop.spec.ts:67` | 1 | 0.5 | 640 |
| `members.spec.ts:145` | 1 | 0.5 | 800 |
| `members.spec.ts:83` | 2 | 1.4 | 640·800 |
| `toolbarfit.desktop.spec.ts:306` | 6 | 4.8 | 740·760·844 |

### C 폰 375·412 (390 와 함께 도는 폭 행렬) — 9칸 · 4.4초

| 파일:줄 | 칸 | 초 | 폭 |
|---|---|---|---|
| `formatbar.desktop.spec.ts:132` | 6 | 3.0 | 375·412 |
| `formatbar.desktop.spec.ts:67` | 1 | 0.5 | 375 |
| `phone.spec.ts:70` | 2 | 0.9 | 375·412 |

### D 태블릿 820 — 13칸 · 5.6초

| 파일:줄 | 칸 | 초 | 폭 |
|---|---|---|---|
| `headerfit.desktop.spec.ts:78` | 1 | 0.3 | 820 |
| `textboxedge.spec.ts:83` | 1 | 0.4 | 820 |
| `textboxhandle.spec.ts:9` | 2 | 0.8 | 820 |
| `textboxneighbor.spec.ts:10` | 2 | 0.9 | 820 |
| `textboxneighbor.spec.ts:21` | 4 | 1.8 | 820 |
| `textboxneighbor.spec.ts:30` | 1 | 0.5 | 820 |
| `textboxtouch.spec.ts:42` | 1 | 0.4 | 820 |
| `textboxtouch.spec.ts:7` | 1 | 0.5 | 820 |

### E 1024 — 3칸 · 1.2초

| 파일:줄 | 칸 | 초 | 폭 |
|---|---|---|---|
| `headerfit.desktop.spec.ts:34` | 1 | 0.3 | 1024 |
| `people.desktop.spec.ts:154` | 1 | 0.4 | 1024 |
| `people.desktop.spec.ts:24` | 1 | 0.5 | 1024 |

### F 1440 — 8칸 · 24.4초

| 파일:줄 | 칸 | 초 | 폭 |
|---|---|---|---|
| `formatbar.desktop.spec.ts:684` | 8 | 24.4 | 1440 |

일부 폭만 빠지는 묶음 칸(`toolbarfit.desktop.spec.ts` 59·119·136·187·218·277, 합 28칸·약 12초)은 PR 폭 몫은 PR 에 남고 나머지 폭 몫은 같은 흐름의 밤 칸이 되었다.

## 그 폭에서만 잡힌 지난 결함 (`gh issue view` 증상란 기준)

세 가지로 가른다. 「좁을수록 나빠지는」 결함은 360 에 같은 흐름이 있으면 잡히지만, **지금 360 칸이 그 흐름을 갖고 있지 않다**(360 칸은 오프라인 알약·랜딩·phoneheader·toolbarfit #216 뿐). 줄이려면 해당 흐름을 360 으로 옮겨야 한다.

### 가. 낮은 화면·확대(높이가 원인) — 남는 폭 어디서도 재현 안 됨, 6건

| 이슈 | 폭 | 무엇 |
|---|---|---|
| #236 | 640×400(1280×800 을 200%), 800×450 | 참여자 창 아래가 잘려 「이 노트 삭제」에 닿지 못함 |
| #291 | 640×400 | 서식 막대가 아래 칩에 가려 누를 수 없음 |
| #299 | 844×390·667×375·640×400 | 폰 가로: 도구 막대 아래 단추에 닿지 못함, 돌린 보기 서식 막대가 화면 밖 |
| #308 | 844×390 | 보기 칸·서식 막대·손잡이·도구 막대가 서로 가림 |
| #319 | 844×390 | 폭 720 이하·높이 500 이하에서 서식 막대가 손잡이를 덮음, 아래 막대가 두 줄 |
| #324 | 740×400·760×380 | 721px 이상·높이 500 이하에서 Tab 초점이 화면 밖 |

### 나. 좁은 폰(390·375, 412 는 정상) — 360 칸이 있으면 대신 잡힘, 5건

| 이슈 | 폭 | 무엇 |
|---|---|---|
| #287 | 390·375 | 글꼴 목록이 도구 막대 밖에 잘림 |
| #294 | 390·375(412 정상) | 서식 막대가 왼쪽 화면 밖으로 나감(단추 8개) |
| #301 | 390·375 | 왼쪽 끝 상자의 손잡이가 글을 가림 |
| #171·#203·#414 | 390 | 홈 삭제 사유 화면 밖·닉네임 잘림·오프라인 표시(좁을수록 더 나쁜 방향) |

### 다. 폭 사이의 경계 — 1건

| 이슈 | 폭 | 무엇 |
|---|---|---|
| #220 | 1024(768 과 1280 사이 구간) | 1024~1279 에서 얼굴 3개만 남고 나머지가 「+N」: 남는 폭 768·1280 은 다른 구간이라 이 구간 칸이 없다 |

### 폭과 무관하나 820 에서 처음 잡힌 것 — 입력 방식 때문, 6건

#326·#337·#342·#349·#377·#383(터치 태블릿 820×1180, 손잡이 영역·초점). 820 칸을 빼지 말고 iPad 기본 화면(834)으로 옮기면 잃지 않는다(13칸·5.7초는 그대로 남는다).
#358(1440×900)은 키보드 선택 동작이라 폭과 무관하다(8칸·24.4초. 맥에서는 리눅스 키 동작 차이로 실패하는 칸이라 로컬 시간이 크다. CI 리눅스는 이만큼 걸리지 않는다).

### 센 결과(밤 잡으로 옮긴 뒤에도 PR 검사에서는 이 7건이 안 잡힌다)

- 남는 폭에서 **재현되지 않는 폭 고유 결함: 가 6건 + 다 1건 = 7건**. 360 으로 옮겨야만 잡히는 것 5건(나). 폭 무관 7건.
- 가 6건은 밤 잡에서 하루 늦게 잡힌다. 하루 늦음이 싫으면 낮은 화면 한 폭(844×390)과 640×400 하나씩만 PR 에 남기는 중간안이 있다(#299·#308·#319 는 844×390, #236·#291 은 640×400, #324 는 844×390 에서 Tab 초점 칸을 하나 두면 된다). 가 계열 51칸·30.4초 중 약 10칸만 PR 에 두면 약 24초만 줄어든다.
