import { expect, type Page, type TestInfo } from './fixtures'
import { connected } from './leavehistory'
import { openNote } from './helpers'

/**
 * 문맥 재사용(#437, fixtures.ts)이 칸 사이에 새는 것이 없는지 보는 짝 칸. 앞 칸(`pollute`)이 문맥에 상태를 가능한 한 많이 남기고,
 * 바로 다음 칸(`expectClean`)이 그것이 하나도 보이지 않음을 단언한다. 새 종류의 상태를 알게 되면 여기 두 함수에 한 줄씩 더한다.
 * isolation.spec.ts(iPad)·isolation.desktop.spec.ts(데스크톱)가 같은 칸을 각 프로젝트에서 돌린다.
 */
const ORIGIN_DOC = '/api/client-config'

export async function pollute(page: Page) {
  const context = page.context()
  await page.goto(ORIGIN_DOC)
  // 쿠키(서버가 준 것·자바스크립트가 만든 것)와 로그인
  await context.request.get('/auth/dev-login?kakao_id=9011&next=/api/me')
  await context.addCookies([{ name: 'leak_cookie', value: '1', url: page.url() }])
  // 저장소·전역 상태
  await page.evaluate(async () => {
    localStorage.setItem('leak', '1')
    sessionStorage.setItem('leak', '1')
    window.name = 'leak'
    Object.assign(window, { __leak: 1 })
    document.cookie = 'leak_js=1'
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('leak', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('s')
      open.onsuccess = () => resolve()
      open.onerror = () => reject(open.error)
    })
    await caches.open('leak')
    await (await navigator.storage.getDirectory()).getFileHandle('leak', { create: true })
    history.pushState({}, '', '/leak-1')
    history.pushState({}, '', '/leak-2')
  })
  // service worker: 같은 출처의 스크립트를 route 로 준다
  await context.route('**/leak-sw.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'self.addEventListener("fetch", () => {})' }))
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/leak-sw.js')
  })
  // 가로채기·초기화 스크립트·바인딩
  await page.route('**/api/client-config', (route) => route.fulfill({ json: { leak: true } }))
  await context.route('**/api/me', (route) => route.fulfill({ json: { leak: true } }))
  await page.routeWebSocket(/\/ws\/notes\//, (ws) => ws.close())
  await page.addInitScript(() => Object.assign(window, { __init: 1 }))
  await context.addInitScript(() => Object.assign(window, { __ctxInit: 1 }))
  await page.exposeFunction('leakFn', () => 1)
  // 문맥 설정: 뷰포트·꺼진 망·추가 헤더·권한·미디어·시계
  await page.setViewportSize({ width: 501, height: 402 })
  await context.setOffline(true)
  await context.setExtraHTTPHeaders({ 'x-leak': '1' })
  await context.grantPermissions(['clipboard-read'], { origin: new URL(page.url()).origin })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.clock.install()
  // 남는 탭 하나와 전체 화면(전체 화면은 사용자 조작 없이는 거절될 수 있어 시도만 한다)
  await context.newPage()
  await page.evaluate(() => document.documentElement.requestFullscreen().catch(() => undefined))
}

/** 노트를 열어 보낼 변경을 쥔 채(끊긴 채 글 상자) 끝낸다: 떠남 확인(beforeunload)이 걸려 있어도 다음 칸이 열린다 */
export async function polluteUnsent(page: Page) {
  await openNote(page)
  await connected(page)
  await page.context().setOffline(true)
  await expect(page.getByRole('button', { name: /^오프라인/ })).toBeVisible()
  const v = (await page.locator('.page-viewport').boundingBox())!
  await page.mouse.click(v.x + 80, v.y + 80)
  await page.evaluate(() => {
    addEventListener('beforeunload', (e) => e.preventDefault())
  })
}

export async function expectClean(page: Page, info: TestInfo) {
  const context = page.context()
  const base = new URL(info.project.use.baseURL!)
  const headers: Array<Record<string, string>> = []
  page.on('request', (r) => void r.allHeaders().then((h) => headers.push(h)))

  expect(await context.cookies(), '쿠키').toEqual([])
  expect(page.viewportSize(), '뷰포트').toEqual(info.project.use.viewport)
  expect(context.pages().length, '탭').toBe(1)

  await page.goto(ORIGIN_DOC)
  const seen = await page.evaluate(async () => ({
    localStorage: localStorage.length,
    sessionStorage: sessionStorage.length,
    windowName: window.name,
    global: (window as unknown as Record<string, unknown>).__leak ?? null,
    pageInit: (window as unknown as Record<string, unknown>).__init ?? null,
    contextInit: (window as unknown as Record<string, unknown>).__ctxInit ?? null,
    exposed: typeof (window as unknown as Record<string, unknown>).leakFn,
    documentCookie: document.cookie,
    indexedDB: (await indexedDB.databases()).length,
    caches: (await caches.keys()).length,
    opfs: await (async () => {
      let n = 0
      for await (const _ of (await navigator.storage.getDirectory()).keys()) n += 1
      return n
    })(),
    serviceWorkers: (await navigator.serviceWorker.getRegistrations()).length,
    darkScheme: matchMedia('(prefers-color-scheme: dark)').matches,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    fullscreen: document.fullscreenElement !== null,
    clockInstalled: !Date.now.toString().includes('native code'),
    historyLength: history.length,
    online: navigator.onLine,
  }))
  expect(seen).toMatchObject({
    localStorage: 0,
    sessionStorage: 0,
    windowName: '',
    global: null,
    pageInit: null,
    contextInit: null,
    exposed: 'undefined',
    documentCookie: '',
    indexedDB: 0,
    caches: 0,
    opfs: 0,
    serviceWorkers: 0,
    darkScheme: false,
    reducedMotion: false,
    fullscreen: false,
    clockInstalled: false,
    online: true,
  })
  // route: 앞 칸이 가로챈 응답이 아니라 서버의 응답이 온다
  expect(await page.evaluate(() => fetch('/api/client-config').then((r) => r.json())), 'page.route').not.toEqual({ leak: true })
  expect(await (await context.request.get('/api/me')).json(), '앞 칸의 로그인(9011)·context.route').toMatchObject({ authenticated: false })
  // 추가 헤더·권한
  expect(headers.filter((h) => 'x-leak' in h), 'setExtraHTTPHeaders').toEqual([])
  expect(await page.evaluate(() => navigator.permissions.query({ name: 'clipboard-read' as PermissionName }).then((p) => p.state)), 'grantPermissions').not.toBe('granted')
  // 웹소켓 가로채기: 앞 칸이 닫아 버린 웹소켓이 아니라 서버에 실제로 붙는다
  await openNote(page)
  await connected(page)
  expect(new URL(page.url()).origin).toBe(base.origin)
}
