import { expect, type APIRequestContext, type BrowserContext, type CDPSession, type Page, type WebSocketRoute } from '@playwright/test'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as syncProtocol from 'y-protocols/sync'
import * as Y from 'yjs'
import { decodePoints } from '../src/page/pointCodec'
import { loginAs } from './auth'

export type Pt = { x: number; y: number }
export type SavedStroke = { id: string; tool: string; width: number; points: number[] }
export type SavedBox = { id: string; x: number; y: number }

/** 이 시험이 보낸 Yjs 갱신을 모아 둔 문서. 서버를 거치지 않고 브라우저가 보낸 것을 그대로 본다. */
export type Saved = {
  strokes(): SavedStroke[]
  boxes(): SavedBox[]
}

const MESSAGE_SYNC = 0

/**
 * dev-login → 새 노트(API) → 노트 화면. 웹소켓으로 나가는 Yjs 갱신을 엿보아 저장된 획·글 상자를 읽게 한다.
 * kakaoId를 주면 그 계정으로 들어간다(칸마다 계정을 따로 쓸 때).
 */
export async function openNote(page: Page, { kakaoId = 9001 }: { kakaoId?: number } = {}): Promise<Saved> {
  const doc = new Y.Doc()
  page.on('websocket', (ws) => {
    ws.on('framesent', ({ payload }) => {
      if (typeof payload === 'string') return
      const decoder = decoding.createDecoder(new Uint8Array(payload))
      if (decoding.readVarUint(decoder) !== MESSAGE_SYNC) return
      syncProtocol.readSyncMessage(decoder, encoding.createEncoder(), doc, 'e2e')
    })
  })
  // 로그인·노트 만들기는 화면을 거치지 않고 API로(시험 시간 한도). 로그인은 전역 준비가 적어 둔 쿠키를 얹는다(e2e/auth.ts)
  const api = page.context().request
  await loginAs(page.context(), kakaoId)
  const csrf = (await page.context().cookies()).find((c) => c.name === 'csrftoken')?.value ?? ''
  const res = await api.post('/api/notes', { data: { name: 'e2e', memberLimit: 2 }, headers: { 'X-CSRFToken': csrf } })
  const { id } = (await res.json()) as { id: string }
  await page.goto(`/note/${id}`)
  await page.locator('.page-frame').waitFor()
  return {
    strokes: () =>
      [...doc.getMap<Y.Map<unknown>>('strokes').entries()].map(([sid, m]) => {
        const pts = m.get('pts')
        return {
          id: sid,
          tool: String(m.get('tool')),
          width: Number(m.get('width')),
          points: pts instanceof Uint8Array ? decodePoints(pts) : ((m.get('points') as number[] | undefined) ?? []),
        }
      }),
    boxes: () =>
      [...doc.getMap<Y.Map<unknown>>('textboxes').entries()].map(([bid, m]) => ({
        id: bid,
        x: Number(m.get('x')),
        y: Number(m.get('y')),
      })),
  }
}

/**
 * 크기마다 같은 흐름을 도는 칸을 한 시험으로 묶는다(#437). 첫 크기에서 노트를 열고, 다음 크기부터는 같은 노트를 그 크기로 새로 읽는다
 * (브라우저 문맥·로그인·노트 만들기를 크기마다 되풀이하지 않는다. 저장소는 비워서 크기마다 새 방문과 같게 읽는다).
 * 호출 전에 route·addInitScript 를 걸어 두면 모든 크기에 적용된다. 한 시험 3초 한도 때문에 한 번에 3크기 안팎으로 묶는다.
 */
export async function eachSize<S extends { width: number; height: number }>(page: Page, sizes: readonly S[], body: (size: S) => Promise<void>): Promise<Saved> {
  await page.setViewportSize(sizes[0])
  const saved = await openNote(page)
  for (const [i, size] of sizes.entries()) {
    if (i > 0) {
      // 집중 모드는 전체 화면이라 크기를 바꾸려면 먼저 나온다
      await page.evaluate(() => document.fullscreenElement && document.exitFullscreen())
      await page.setViewportSize(size)
      await page.evaluate(() => {
        localStorage.clear()
        sessionStorage.clear()
      })
      await page.reload()
      await page.locator('.page-frame').waitFor()
    }
    await body(size)
  }
  return saved
}

/** 목록을 n개씩 묶는다(크기 행렬을 한 시험 몇 크기씩으로 나눌 때) */
export function chunks<T>(xs: readonly T[], n: number): T[][] {
  return Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n))
}

/** 저장된 획이 n개가 될 때까지 기다린다(고정 대기 없이 사건을 폴링). */
export async function savedStrokes(_page: Page, saved: Saved, n: number): Promise<SavedStroke[]> {
  await expect.poll(() => saved.strokes().length, { timeout: 2_000, intervals: [20, 50, 100] }).toBe(n)
  return saved.strokes()
}

/** CDP로 펜(스타일러스)과 손가락을 흉내 낸다. 좌표는 CSS 픽셀. */
export class Hands {
  private cdp: CDPSession
  private constructor(cdp: CDPSession) {
    this.cdp = cdp
  }
  static async on(page: Page): Promise<Hands> {
    return new Hands(await page.context().newCDPSession(page))
  }

  private mouse(type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', p: Pt, force: number, down: boolean, pointerType: 'pen' | 'mouse' = 'pen') {
    return this.cdp.send('Input.dispatchMouseEvent', {
      type,
      x: p.x,
      y: p.y,
      button: down || type === 'mouseReleased' ? 'left' : 'none',
      buttons: down ? 1 : 0,
      clickCount: type === 'mouseMoved' ? 0 : 1,
      pointerType,
      force,
    })
  }

  /** 펜으로 한 획. force는 점마다의 필압(0~1). */
  async penStroke(path: (Pt & { force?: number })[]) {
    const [first, ...rest] = path
    const last = path[path.length - 1]
    // CDP는 한 세션에서 보낸 순서대로 처리하므로 왕복을 기다리지 않고 한꺼번에 보낸다(시험 시간 한도)
    await Promise.all([
      this.mouse('mouseMoved', first, 0, false),
      this.mouse('mousePressed', first, first.force ?? 0.5, true),
      ...rest.map((p) => this.mouse('mouseMoved', p, p.force ?? 0.5, true)),
      this.mouse('mouseReleased', last, 0, false),
    ])
  }

  /** 마우스로 한 획(펜을 보이지 않으려고 쓴다: 펜을 쓰면 손가락은 스크롤만 한다). */
  async mouseStroke(path: Pt[]) {
    const [first, ...rest] = path
    const last = path[path.length - 1]
    await Promise.all([
      this.mouse('mouseMoved', first, 0, false, 'mouse'),
      this.mouse('mousePressed', first, 0.5, true, 'mouse'),
      ...rest.map((p) => this.mouse('mouseMoved', p, 0.5, true, 'mouse')),
      this.mouse('mouseReleased', last, 0, false, 'mouse'),
    ])
  }

  private touch(type: 'touchStart' | 'touchMove' | 'touchEnd', points: (Pt & { id: number })[]) {
    return this.cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : points.map((p) => ({ x: p.x, y: p.y, id: p.id, force: 0.5 })),
    })
  }

  // 손가락 입력(핀치 빼고)도 펜·마우스처럼 왕복을 기다리지 않고 한꺼번에 보낸다(CDP는 한 세션에서 보낸 차례대로 처리한다).
  // 하나씩 기다리면 touchMove마다 렌더러의 다음 프레임을 기다려 20걸음 끌기가 0.7초, 붐비면 몇 초가 되어 3초 한도를 넘었다(#344).

  /** 한 손가락으로 from→to를 steps번에 나눠 끈다. */
  async fingerDrag(from: Pt, to: Pt, steps = 8) {
    const at = (t: number) => [{ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, id: 1 }]
    await Promise.all([
      this.touch('touchStart', at(0)),
      ...Array.from({ length: steps }, (_, i) => this.touch('touchMove', at((i + 1) / steps))),
      this.touch('touchEnd', []),
    ])
  }

  /** 손가락 하나로 톡 누른다. */
  async fingerTap(p: Pt) {
    await Promise.all([this.touch('touchStart', [{ ...p, id: 1 }]), this.touch('touchEnd', [])])
  }

  /** 두 손가락을 나란히 d만큼 끈다(두 손가락 스크롤). 둘 사이 간격은 gap으로 그대로다. */
  async twoFingerDrag(from: Pt, d: Pt, gap = 120, steps = 10) {
    const two = (t: number) => [
      { x: from.x - gap / 2 + d.x * t, y: from.y + d.y * t, id: 1 },
      { x: from.x + gap / 2 + d.x * t, y: from.y + d.y * t, id: 2 },
    ]
    await Promise.all([
      this.touch('touchStart', two(0)),
      ...Array.from({ length: steps }, (_, i) => this.touch('touchMove', two((i + 1) / steps))),
      this.touch('touchEnd', []),
    ])
  }

  /** 두 손가락을 가운데 c 주위로 벌린다(간격 from→to). */
  async pinch(c: Pt, from: number, to: number, steps = 8) {
    const two = (d: number) => [
      { x: c.x - d / 2, y: c.y, id: 1 },
      { x: c.x + d / 2, y: c.y, id: 2 },
    ]
    // 핀치는 한 걸음씩 기다린다: 배율은 프레임마다 반영되어, 한꺼번에 보내면 벌린 만큼 커지지 않는다
    await this.touch('touchStart', two(from))
    for (let i = 1; i <= steps; i++) await this.touch('touchMove', two(from + ((to - from) * i) / steps))
    await this.touch('touchEnd', [])
  }

  /** 첫 손가락을 먼저 누르고(그 누름이 처리된 뒤) 둘째 손가락을 더해 가운데 c 주위로 벌린다(간격 from→to). */
  async pinchAfterFirst(c: Pt, from: number, to: number, steps = 8) {
    const one = { x: c.x - from / 2, y: c.y, id: 1 }
    const two = (d: number) => [
      { x: c.x - d / 2, y: c.y, id: 1 },
      { x: c.x + d / 2, y: c.y, id: 2 },
    ]
    await this.touch('touchStart', [one])
    await this.touch('touchStart', two(from))
    for (let i = 1; i <= steps; i++) await this.touch('touchMove', two(from + ((to - from) * i) / steps))
    await this.touch('touchEnd', [])
  }
}

/** 다음 두 프레임까지 기다린다(렌더·rAF에 맡긴 일이 끝나게). 시간이 아니라 프레임 사건이다. */
export function nextFrames(page: Page) {
  return page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
}

/** 화면 맞춤 배율(장 폭에 대한 화면 폭). */
export function frameScale(page: Page) {
  return page.locator('.page-frame').evaluate((el) => el.getBoundingClientRect().width / 1600)
}

/** 화면 맞춤에서 확대 단추를 n번 눌러 종이가 스크롤되게 한다. 작은 화면은 배율 줄이 없어 단축키(=)로 한다(#395). */
export async function zoomIn(page: Page, times = 2, via: 'button' | 'key' = 'button') {
  const button = page.getByRole('button', { name: '확대', exact: true })
  for (let i = 0; i < times; i++) {
    // 단추를 누르면 칸마다 단추가 보이고 안 움직이길 기다리는 왕복이 든다. 배율만 올리면 되는 칸은 단축키로 한다(#437)
    if (via === 'button' && (await button.count())) await button.click()
    else await page.keyboard.press('Equal')
  }
}

/** 보기 돌리기 단추(시계·반시계·뒤집기·원위치). 작은 화면은 「돌리기」를 먼저 펼쳐야 나온다(#395). */
export async function rotateButton(page: Page, name: string) {
  // 폭을 바꾼 직후에는 아직 넓은 화면 단추가 남아 있을 수 있어 DOM이 아니라 폭(PHONE_QUERY)으로 가른다
  if ((page.viewportSize()?.width ?? Infinity) <= 720) {
    const toggle = page.getByRole('button', { name: /^화면 돌리기(·배율, 지금 \d+%)?$/ })
    await toggle.waitFor()
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.tap()
  }
  return page.getByRole('button', { name, exact: true })
}

export const scrollTopOf = (page: Page) => page.locator('.page-viewport').evaluate((el) => el.scrollTop)
export const zoomPercent = async (page: Page) =>
  Number.parseInt((await page.getByRole('button', { name: '폭에 맞추기' }).textContent()) ?? '0', 10)

/**
 * 펜 지우개 버튼을 누른 채 긋기(#95): 펜 PointerEvent에 button 5·buttons 32를 실어 지면에 보낸다.
 * CDP 한계: Input.dispatchMouseEvent의 button은 none·left·middle·right·back·forward뿐이고 buttons도 그 다섯 비트만
 * 옮겨서(32를 주면 버린다) 지우개 버튼을 낼 수 없다. 그래서 이 입력만 페이지 안에서 PointerEvent를 만들어 보낸다.
 * pointerId는 늘 살아 있는 마우스 포인터(1)를 빌린다(없는 id면 setPointerCapture가 예외를 던진다).
 */
export async function penEraserStroke(page: Page, path: Pt[]) {
  await page.locator('.page-frame').evaluate((el, pts) => {
    const fire = (type: string, p: { x: number; y: number }, button: number, buttons: number) =>
      el.dispatchEvent(
        new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: 'pen', isPrimary: true, clientX: p.x, clientY: p.y, button, buttons, pressure: buttons ? 0.5 : 0 }),
      )
    fire('pointerdown', pts[0], 5, 32)
    for (const p of pts.slice(1)) fire('pointermove', p, -1, 32)
    fire('pointerup', pts[pts.length - 1], 5, 0)
  }, path)
}

/**
 * 접속자(presence)를 서버 없이 더하고 뺀다. 웹소켓을 그대로 서버에 잇고, 화면 쪽으로 awareness 메시지를 끼워 넣는다.
 * openNote보다 먼저 부른다.
 */
export async function fakePeers(page: Page) {
  let socket: WebSocketRoute | undefined
  await page.routeWebSocket(/\/ws\/notes\//, (ws) => {
    ws.connectToServer()
    socket = ws
  })
  let clock = 0
  let shown = 0
  return async (others: number, names: string[] = []) => {
    const update = encoding.createEncoder()
    const count = Math.max(others, shown)
    clock++
    encoding.writeVarUint(update, count)
    for (let i = 0; i < count; i++) {
      encoding.writeVarUint(update, 1000 + i)
      encoding.writeVarUint(update, clock)
      encoding.writeVarString(update, JSON.stringify(i < others ? { nickname: names[i] ?? `푸른 펭귄${i}`, color: '#5E6270' } : null))
    }
    shown = others
    const message = encoding.createEncoder()
    encoding.writeVarUint(message, 1) // MESSAGE_AWARENESS
    encoding.writeVarUint8Array(message, encoding.toUint8Array(update))
    socket!.send(Buffer.from(encoding.toUint8Array(message)))
    await expect(page.getByRole('group', { name: `지금 접속 ${others + 1}명` })).toBeVisible()
  }
}

/** 이 뒤로 여는 웹소켓에서 서버가 보내 준 문서(새로고침 뒤 서버에 남은 것을 본다). */
export function serverDoc(page: Page) {
  const doc = new Y.Doc()
  let synced = false
  page.on('websocket', (ws) => {
    ws.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string') return
      const decoder = decoding.createDecoder(new Uint8Array(payload))
      if (decoding.readVarUint(decoder) !== MESSAGE_SYNC) return
      const type = syncProtocol.readSyncMessage(decoder, encoding.createEncoder(), doc, 'server')
      if (type === syncProtocol.messageYjsSyncStep2) synced = true
    })
  })
  return { synced: () => synced, strokes: () => doc.getMap('strokes').size, boxes: () => doc.getMap('textboxes').size }
}

/**
 * 폰 폭에서 「화면 고정」을 켠다. 풀려 있으면 작은 글 상자를 고칠 때 화면이 확대돼(#443-11) 맞춤 배율의 자리로 누르는 시험이 어긋난다.
 */
export const lockView = (page: Page) => page.getByRole('button', { name: /^화면 고정/ }).tap()

/**
 * 지면을 눌러 새 글 상자를 만든 뒤, 새 상자의 편집기가 초점을 받을 때까지 기다린다. 치기 전에 부른다.
 * 새 편집기는 누른 뒤 한 프레임쯤(15~25ms, 붐비면 더) 지나 초점을 받는다: 그 전에 치면 글이 쓰던 상자로 가거나 사라진다(#344).
 */
export async function newBoxFocused(page: Page) {
  const writing = page.locator('.textbox.is-focused .textbox-editor')
  await expect(writing).toBeFocused()
  await expect(writing).toHaveText('')
}

/**
 * 초점을 받은 글 상자 편집기가 선택을 화면에 다시 쓰는 일을 마칠 때까지 기다린다. 초점 직후 End·화살표로 커서를 옮기기 전에 부른다(#367).
 * ProseMirror는 초점을 받으면 20ms 타이머 뒤 편집기 선택을 화면 선택에 다시 쓴다(prosemirror-view의 focus 처리기). 그 사이 친 End·Shift+←를
 * 편집기가 아직 읽지 못했으면 화면 선택이 초점 때 자리로 돌아간다(사람 손은 초점 뒤 20ms 안에 치지 못한다).
 * 같은 지연으로 나중에 건 타이머는 먼저 건 타이머 뒤에 돈다(HTML 타이머 순서): 시간을 짐작한 대기가 아니라 그 타이머가 돈 뒤라는 사건이다.
 */
export async function editorFocusSettled(page: Page) {
  await expect(page.locator('.textbox-editor:focus')).toHaveCount(1)
  // eslint-disable-next-line no-restricted-globals -- 시간 대기가 아니다: 편집기의 20ms 타이머 뒤에 줄 서는 타이머다(위 설명)
  await page.evaluate(() => new Promise<void>((r) => setTimeout(r, 20)))
}

/** 화면 선택이 초점 받은 편집기 글 끝에 접혀 있는지(End가 먹었는지) */
export function caretAtEnd(page: Page) {
  return page.evaluate(() => {
    const el = document.querySelector('.textbox-editor:focus')
    const sel = window.getSelection()
    if (!el || !sel?.focusNode || !sel.isCollapsed || !el.contains(sel.focusNode)) return false
    const before = document.createRange()
    before.selectNodeContents(el)
    before.setEnd(sel.focusNode, sel.focusOffset)
    return before.toString().length === el.textContent!.length
  })
}

/** e2e 백엔드(backend.sh)가 운영자로 둔 개발 로그인 계정 */
export const STAFF_KAKAO_ID = 8999

/** 칸마다 겹치지 않는 개발 로그인 계정(홈 목록이 다른 칸·지난 실행의 노트로 붐비지 않게). */
export const freshKakaoId = () => 100_000 + Math.floor(Math.random() * 1_000_000_000)

/** 이 컨텍스트로 개발 로그인하고, CSRF 머리를 실어 API를 부르는 함수를 돌려준다. */
export async function apiAs(context: BrowserContext, kakaoId: number) {
  await loginAs(context, kakaoId)
  const csrf = (await context.cookies()).find((c) => c.name === 'csrftoken')?.value ?? ''
  return async (method: 'GET' | 'POST', url: string, data?: object) => {
    const res = await context.request.fetch(url, { method, data, headers: { 'X-CSRFToken': csrf } })
    expect(res.ok(), `${method} ${url} → ${res.status()}`).toBe(true)
    return res.json() as Promise<Record<string, unknown>>
  }
}

/** 받은 Yjs 동기화 메시지를 모아 둔 문서(길을 가로챈 웹소켓에서 서버→화면 메시지를 넣는다). */
export function syncedDoc() {
  const doc = new Y.Doc()
  return {
    feed(payload: string | Buffer) {
      if (typeof payload === 'string') return
      const decoder = decoding.createDecoder(new Uint8Array(payload))
      if (decoding.readVarUint(decoder) !== MESSAGE_SYNC) return
      syncProtocol.readSyncMessage(decoder, encoding.createEncoder(), doc, 'server')
    },
    strokes: () => doc.getMap('strokes').size,
  }
}

/** API로 노트를 만든다(만든 사람이 들어가 있다). */
export async function createNote(request: APIRequestContext, { kakaoId = 9001, memberLimit = 2 } = {}): Promise<string> {
  await request.get(`/auth/dev-login?kakao_id=${kakaoId}&next=/api/me`)
  const csrf = (await request.storageState()).cookies.find((c) => c.name === 'csrftoken')?.value ?? ''
  const res = await request.post('/api/notes', { data: { name: 'e2e', memberLimit }, headers: { 'X-CSRFToken': csrf } })
  expect(res.ok(), `POST /api/notes → ${res.status()} ${await res.text()}`).toBe(true)
  return ((await res.json()) as { id: string }).id
}

/** 화면 없이 노트를 지켜보는 사람(Node Yjs 연결). 브라우저 하나를 띄우는 대신 쓴다(두 사람 칸의 시험 시간 한도, #344). */
export type Watcher = {
  /** 서버와 맞춘 문서. 여기에 바꾼 것은 서버로 나간다(남의 화면에서 그린 것처럼) */
  doc: Y.Doc
  strokes(): number
  /** 글 상자들의 글을 이어 붙인 것 */
  text(): string
  /** 지켜보는 사람이 보는 다른 사람들의 접속 상태 */
  others(): Record<string, unknown>[]
  /** 지금 보이는 다른 사람을 목록에서 뺀다. 30초 소식이 없어 빼는 것(y-protocols outdatedTimeout)과 같다: 본 clock은 남는다. */
  forget(): void
  /** 연결이 열려 있어 바꾼 것이 지금 서버로 나가는지 */
  isOpen(): boolean
  close(): void
}

export async function watchNote(request: APIRequestContext, noteId: string, baseURL: string): Promise<Watcher> {
  // 노트에 들어가며 지금 장의 key를 받는다
  const res = await request.get(`/api/notes/${noteId}`)
  expect(res.ok(), `GET /api/notes/${noteId} → ${res.status()}`).toBe(true)
  const { page } = (await res.json()) as { page: { key: string } }
  const cookie = (await request.storageState()).cookies.map((c) => `${c.name}=${c.value}`).join('; ')
  const origin = new URL(baseURL).origin
  const doc = new Y.Doc()
  const aw = new awarenessProtocol.Awareness(doc)
  const ws = new WebSocket(`${origin.replace(/^http/, 'ws')}/ws/notes/${noteId}/pages/${page.key}`, { headers: { cookie, origin } } as never)
  ws.binaryType = 'arraybuffer'
  const send = (enc: encoding.Encoder) => ws.readyState === WebSocket.OPEN && ws.send(encoding.toUint8Array(enc))
  doc.on('update', (update: Uint8Array, by: unknown) => {
    if (by === 'server') return
    const enc = encoding.createEncoder()
    encoding.writeVarUint(enc, MESSAGE_SYNC)
    syncProtocol.writeUpdate(enc, update)
    send(enc)
  })
  let onSynced = () => {}
  const synced = new Promise<void>((resolve) => (onSynced = resolve))
  ws.onmessage = ({ data }) => {
    const decoder = decoding.createDecoder(new Uint8Array(data as ArrayBuffer))
    const kind = decoding.readVarUint(decoder)
    if (kind === MESSAGE_SYNC) {
      const reply = encoding.createEncoder()
      encoding.writeVarUint(reply, MESSAGE_SYNC)
      if (syncProtocol.readSyncMessage(decoder, reply, doc, 'server') === syncProtocol.messageYjsSyncStep2) onSynced()
      if (encoding.length(reply) > 1) send(reply)
    } else if (kind === 1) {
      awarenessProtocol.applyAwarenessUpdate(aw, decoding.readVarUint8Array(decoder), 'server')
    }
  }
  const opened = new Promise<void>((resolve, reject) => {
    ws.onerror = () => reject(new Error(`지켜보는 연결 실패: /ws/notes/${noteId}`))
    ws.onopen = () => {
      const step1 = encoding.createEncoder()
      encoding.writeVarUint(step1, MESSAGE_SYNC)
      syncProtocol.writeSyncStep1(step1, doc)
      send(step1)
      // 서버는 이쪽 접속 상태를 받은 뒤에 다른 사람들의 상태를 보낸다
      aw.setLocalState({ cursor: null })
      const me = encoding.createEncoder()
      encoding.writeVarUint(me, 1)
      encoding.writeVarUint8Array(me, awarenessProtocol.encodeAwarenessUpdate(aw, [doc.clientID]))
      send(me)
      resolve()
    }
  })
  await opened
  await synced
  const others = () => [...aw.getStates().entries()].filter(([id]) => id !== doc.clientID).map(([, s]) => s)
  return {
    doc,
    strokes: () => doc.getMap('strokes').size,
    text: () =>
      [...doc.getMap<Y.Map<unknown>>('textboxes').values()]
        .map((m) => {
          const c = m.get('content')
          return c instanceof Y.XmlFragment ? c.toString() : String(c ?? '')
        })
        .join('\n')
        .replace(/<[^>]*>/g, ''),
    others,
    forget: () => awarenessProtocol.removeAwarenessStates(aw, [...aw.getStates().keys()].filter((id) => id !== doc.clientID), 'timeout'),
    isOpen: () => ws.readyState === WebSocket.OPEN,
    close: () => {
      aw.destroy()
      ws.close()
    },
  }
}

/** 지금 KST 시. 0시대에는 지난 봉인 시각을 고를 수 없어 바로 봉인을 만들 수 없다 */
export const kstHour = () => (new Date().getUTCHours() + 9) % 24

/**
 * 바로 봉인: 만든 사람이 새 페이지 시각을 지금 시로 바꿔 지금 장을 닫는다(노트 하나에 한 번, #373).
 * request는 만든 사람으로 로그인한 것(page.context().request 또는 createNote에 준 request). PATCH를 보내기 직전 시각(ms)을 돌려준다.
 */
export async function sealNow(request: APIRequestContext, noteId: string): Promise<number> {
  const csrf = (await request.storageState()).cookies.find((c) => c.name === 'csrftoken')?.value ?? ''
  const at = Date.now()
  const res = await request.patch(`/api/notes/${noteId}`, { data: { sealHour: kstHour() }, headers: { 'X-CSRFToken': csrf } })
  expect(res.ok(), `PATCH sealHour → ${res.status()}`).toBe(true)
  return at
}

export type PageBox = { id: string; x: number; y: number; width: number; text: string; html: string }
/** 서버에 저장된 장 하나(봉인한 장 또는 지금 장) */
export type PageDoc = { strokes: { id: string; author: string }[]; boxes: PageBox[] }

function readPage(update: Buffer): PageDoc {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, new Uint8Array(update))
  return {
    strokes: [...doc.getMap<Y.Map<unknown>>('strokes').entries()].map(([id, m]) => ({ id, author: String(m.get('author')) })),
    boxes: [...doc.getMap<Y.Map<unknown>>('textboxes').entries()].map(([id, m]) => {
      const c = m.get('content')
      const html = c instanceof Y.XmlFragment ? c.toString() : String(c ?? '')
      return { id, x: Number(m.get('x')), y: Number(m.get('y')), width: Number(m.get('width')), html, text: html.replace(/<[^>]*>/g, '') }
    }),
  }
}

/** 이 노트의 지금 장(서버 저장본) */
export async function todayPage(request: APIRequestContext, noteId: string): Promise<PageDoc> {
  const res = await request.get(`/api/notes/${noteId}/today`)
  expect(res.ok(), `GET today → ${res.status()}`).toBe(true)
  return readPage(await res.body())
}

/**
 * 이 노트에서 마지막으로 봉인한 장. 화면은 교체 알림으로 먼저 바뀌어 그때 봉인한 장이 아직 기록에 없을 수 있다: 기록에 오를 때까지 기다린다.
 * 봉인 직후에는 늦게 받은 편집이 더 합쳐질 수 있어 부를 때마다 새로 읽는다.
 * 기다리는 사건은 「장이 기록에 오른다」이다: 서버가 모아 두던 편집이 저장되며(0.3초마다) 합쳐지는 데 걸리는 시간은 붐비는 실행기에서 1초를 넘기도 해서(#437)
 * 따로 한도를 두지 않고 시험 한도(3초)까지 사건을 기다린다.
 */
export async function sealedPage(request: APIRequestContext, noteId: string): Promise<PageDoc> {
  let list: { key: string }[] = []
  await expect
    .poll(async () => (list = (await (await request.get(`/api/notes/${noteId}/pages`)).json()) as { key: string }[]).length, { intervals: [20, 50, 100] })
    .toBeGreaterThan(0)
  const res = await request.get(`/api/notes/${noteId}/pages/${list[list.length - 1].key}`)
  expect(res.ok(), `GET sealed page → ${res.status()}`).toBe(true)
  return readPage(await res.body())
}
