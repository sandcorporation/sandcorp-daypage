/**
 * 브라우저 문맥을 칸 사이에 이어 쓰지 않고(새 문맥) 도는 spec(#437). playwright.config.ts 의 `*-fresh` 프로젝트가 이 목록을 쓴다.
 * 문맥을 이어 쓰면 Playwright 가 되돌리지 못하는 것에 기대는 칸만 여기 둔다. 어느 파일을 왜 뺐는지는 MOVED.md 5절.
 */
export const FRESH_SPECS = [
  // 이동 기록(뒤로·앞으로·bfcache): 되돌릴 수 없고, 앞 칸의 항목이 뒤로 한 번 아래에 남는다
  'leavehistory',
  'leavehistory-bfcache',
  'backguard',
  'backguard.desktop',
  'leftunsent.desktop',
  // 끊긴 소켓(routeWebSocket)을 쥔 채 끝나는 칸(#464·#462)
  'catchup.desktop',
  'carryover.desktop',
  // 떠남 확인(beforeunload)·가짜 시계·끊긴 소켓을 쥔 채 끝나는 칸이 많아, 다음 칸의 about:blank 이동이 막히면 앞 칸 주소가 다음 칸에 남는다(#312 1번째가 잡았다)
  'reconnect.desktop',
  // 렌더러에 남는 웹 글꼴 캐시: 문맥을 이어 쓰면 글꼴이 바로 있어 줄바꿈 위치가 새 문맥과 달라진다(#423 390 이 [1,2,1] 대신 [1,1,1,1])
  'landing-sheet',
] as const

const pattern = (names: readonly string[]) => new RegExp(`(^|/)(${names.map((s) => s.replace(/\./g, '\\.')).join('|')})\\.spec\\.ts$`)

/** 파일 이름(`e2e/` 아래, `.spec.ts` 앞)이 새 문맥 목록에 드는가 */
export const FRESH = pattern(FRESH_SPECS)
/** 그중 데스크톱 프로젝트(이름이 `.desktop.spec.ts`)에서 도는 것 */
export const FRESH_DESKTOP = pattern(FRESH_SPECS.filter((s) => s.endsWith('.desktop')))
/** 그중 iPad 프로젝트에서 도는 것 */
export const FRESH_IPAD = pattern(FRESH_SPECS.filter((s) => !s.endsWith('.desktop')))
