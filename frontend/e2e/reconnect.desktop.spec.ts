import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { createNote, freshKakaoId, newBoxFocused, openNote, watchNote, type Watcher } from './helpers'

/** 짧은 간격으로 폴링한다(기본 간격 100·250·500ms는 한 번에 수백 ms를 먹는다) */
const FAST = { intervals: [20, 50, 100] }


// #230 연결이 끊겼다 이어진 사람이 다른 사람의 「지금 접속」에 몇 초 안에 돌아온다.
// 옛 연결은 서버가 끊긴 줄 모른 채 남는다(반쯤 열림). 지켜보는 사람(A)은 화면 없이 Node Yjs 연결로 둔다(helpers.watchNote):
// 브라우저 둘을 열면 한가할 때도 2초가 넘어 붐비면 3초 한도를 넘었다(#344). A가 30초 소식이 없는 사람을 빼는 것
// (y-protocols outdatedTimeout)은 `forget`으로 흉내 낸다. 본 clock은 남으므로, 다시 이은 사람의 clock이 처음부터
// 시작하면 A가 버리는 것(#230)도 그대로 드러난다. A의 화면이 접속 상태를 그리는 것은 vitest(usePresence·PresenceBar)가 본다.

/** A(Node, 노트 주인)가 지켜보는 노트에 B(`page`)가 들어온다. `cut`은 B의 망을 끊고 `restore`는 다시 잇는다. */
async function withDroppable(page: Page, request: APIRequestContext, baseURL: string | undefined) {
  await page.clock.install()
  // 오프라인 동안 오가는 것을 끊고, 화면이 닫은 옛 연결은 서버에 알리지 않는다(서버 쪽은 열린 채 남는다).
  let offline = false
  let connections = 0
  await page.routeWebSocket(/\/ws\/notes\//, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((m) => !offline && server.send(m))
    server.onMessage((m) => !offline && ws.send(m))
    ws.onClose(() => {})
    server.onClose(() => {})
    connections++
  })
  // A의 노트·연결과 B의 로그인을 함께 준비한다(시험 시간 한도)
  const [{ noteId, seen }] = await Promise.all([
    createNote(request).then(async (noteId) => ({ noteId, seen: await watchNote(request, noteId, baseURL!) })),
    page.context().request.get('/auth/dev-login?kakao_id=9002&next=/api/me'),
  ])
  await page.goto(`/note/${noteId}`)
  await page.locator('.page-frame').waitFor()
  await expect.poll(() => seen.others().length, FAST).toBe(1)

  /** B가 끊기고, A가 B를 목록에서 뺄 때까지(30초 소식 없음) */
  const cut = async () => {
    await drop()
    seen.forget()
    expect(seen.others()).toHaveLength(0)
  }
  const restore = async () => {
    offline = false
    await page.context().setOffline(false)
    await expect.poll(() => connections, FAST).toBe(2)
  }
  /** B의 망만 끊는다(A의 목록에서 빼지 않는다). 멈춘 탭은 그리지 못하므로 shown=false로 화면 확인을 건너뛴다. */
  const drop = async ({ shown = true } = {}) => {
    await page.context().setOffline(true)
    offline = true
    if (shown) await expect(page.getByRole('button', { name: '오프라인 · 탭을 닫지 마세요. 다시 연결되면 맞춰져요' })).toBeVisible()
  }
  watchers.push(seen)
  return { other: page, cut, drop, restore, seen }
}

const watchers: Watcher[] = []
test.afterEach(() => watchers.splice(0).forEach((w) => w.close()))

test('#230 오프라인이었다 다시 연결되면, 옛 연결이 남아 있어도 다른 사람 목록에 곧 돌아온다', async ({ page, request, baseURL }) => {
  const { cut, restore, seen } = await withDroppable(page, request, baseURL)
  await cut()
  await restore()
  await expect.poll(() => seen.others().length, { ...FAST, timeout: 1_500 }).toBe(1)
})

test('#240 글 상자를 고치는 중에 끊겼다 이어지면, 다른 사람 화면에 「이어 쓰는 중」이 다시 뜬다', async ({ page, request, baseURL }) => {
  const { other, cut, restore, seen } = await withDroppable(page, request, baseURL)
  await other.getByRole('button', { name: '글씨' }).click()
  const viewport = (await other.locator('.page-viewport').boundingBox())!
  await other.mouse.click(viewport.x + 200, viewport.y + 200)
  await other.keyboard.insertText('이어')
  // A의 화면은 고치는 상자(editingBoxId)가 있는 사람을 그 상자에 「이어 쓰는 중」으로 붙인다(TextLayer)
  const editing = () => seen.others().filter((s) => typeof s.editingBoxId === 'string').length
  await expect.poll(editing, FAST).toBe(1)

  await cut()
  await restore()
  // 초점은 상자에 그대로라 B는 아무것도 누르지 않는다
  await expect.poll(editing, { ...FAST, timeout: 1_500 }).toBe(1)
})

test('#242 빈 글 상자를 만든 채 끊겼다 이어져도 상자가 남고, 이어 친 글이 들어간다', async ({ page, request, baseURL }) => {
  const { other, restore, seen } = await withDroppable(page, request, baseURL)
  // 들어올 때의 남은 빈 상자 정리(동기화 1.5초 뒤)를 먼저 지나 보낸다
  await other.clock.runFor(2_000)
  await other.getByRole('button', { name: '글씨' }).click()
  const viewport = (await other.locator('.page-viewport').boundingBox())!
  await other.mouse.click(viewport.x + 200, viewport.y + 200)
  const box = other.getByRole('textbox', { name: '글 상자' })
  await expect(box).toBeFocused()

  await other.context().setOffline(true)
  await expect(other.getByRole('button', { name: '오프라인 · 탭을 닫지 마세요. 다시 연결되면 맞춰져요' })).toBeVisible()
  await other.clock.runFor(5_000)
  await restore()
  await expect(other.getByRole('button', { name: '오프라인 · 탭을 닫지 마세요. 다시 연결되면 맞춰져요' })).toBeHidden()
  await other.clock.runFor(3_000)

  await expect(box).toBeFocused()
  await other.keyboard.type('rv')
  await expect(box).toHaveText('rv')
  await expect.poll(() => seen.text(), FAST).toContain('rv')
})

// #258 소켓이 말없이 죽으면(브라우저 offline 사건 없이) 곧 끊김을 보이고, 그동안 그린 것은 떠나기 전에 묻는다.
// 온라인에서 그리고 서버가 받았다고 답한 뒤에는 묻지 않는다.

/** 서버와 오가는 메시지를 `silent` 동안 말없이 버린다. `answers`는 서버가 보낸 sync step2(받은 것 확인의 답) 수 */
async function withSilentSocket(page: Page) {
  await page.clock.install()
  const link = { silent: false, answers: 0 }
  await page.routeWebSocket(/\/ws\/notes\//, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((m) => !link.silent && server.send(m))
    server.onMessage((m) => {
      if (link.silent) return
      if (typeof m !== 'string' && m[0] === 0 && m[1] === 1) link.answers++
      ws.send(m)
    })
    ws.onClose(() => {})
    server.onClose(() => {})
  })
  await openNote(page)
  await expect(page.getByRole('button', { name: '실시간 연결됨 · 자동 저장' })).toBeVisible()
  return link
}

async function drawLine(page: Page) {
  const v = (await page.locator('.page-viewport').boundingBox())!
  await page.mouse.move(v.x + 100, v.y + 100)
  await page.mouse.down()
  await page.mouse.move(v.x + 200, v.y + 150, { steps: 4 })
  await page.mouse.up()
}

/** 탭을 닫아 본다. 「떠나시겠어요?」를 물었으면 머문다(참) */
async function asksOnClose(page: Page) {
  let asked = false
  page.on('dialog', (d) => {
    asked = d.type() === 'beforeunload'
    void d.dismiss()
  })
  const closed = page.waitForEvent('close').then(() => false)
  await page.close({ runBeforeUnload: true })
  return Promise.race([closed, expect.poll(() => asked).toBe(true).then(() => true)])
}

test('#258 말없이 죽은 소켓 동안 그린 것은 끊김이 드러난 뒤 떠날 때 묻는다', async ({ page }) => {
  const link = await withSilentSocket(page)
  link.silent = true
  await drawLine(page)
  await page.clock.runFor(16_000)
  // 새로 붙은 연결은 열리지만(가로챈 소켓) 서버와 맞추지 못한다: 「연결이 끊겼어요」나 「맞추는 중…」
  await expect(page.locator('.connection-pill')).not.toContainText('실시간 연결됨')
  expect(await asksOnClose(page)).toBe(true)
})

test('#258 온라인에서 그리고 서버가 받은 뒤에는 떠날 때 묻지 않는다', async ({ page }) => {
  const link = await withSilentSocket(page)
  const before = link.answers
  await drawLine(page)
  await page.clock.runFor(400)
  await expect.poll(() => link.answers).toBeGreaterThan(before)
  expect(await asksOnClose(page)).toBe(false)
})

/**
 * 이 장 소켓을 거쳐 가는 틀을 잡아 둘 수 있게 한다. 잡는 동안 오가는 틀을 쌓아 두었다가 놓으면 차례대로 보낸다:
 * 끊긴 줄 모르고 열려 있던 소켓이 다시 통하는 꼴(그 사이 한 내 편집이 봉인 뒤에야 서버에 닿는다). 닫힘은 그대로 전한다.
 */
async function withHeldSocket(page: Page) {
  const queued: (() => void)[] = []
  // 마지막 편집 뒤에 보낸 확인(sync step1)과 그 답(step2): 답이 오면 서버가 그 편집까지 저장했다(src/note/unsent.ts)
  const link = { held: false, asked: false, saved: false }
  await page.routeWebSocket(/\/ws\/notes\//, (ws) => {
    const server = ws.connectToServer()
    const pass = (send: () => void) => (link.held ? queued.push(send) : send())
    ws.onMessage((m) => {
      if (typeof m !== 'string' && m[0] === 0 && m[1] === 2) link.asked = link.saved = false
      if (typeof m !== 'string' && m[0] === 0 && m[1] === 0) link.asked = true
      pass(() => server.send(m))
    })
    server.onMessage((m) => {
      if (typeof m !== 'string' && m[0] === 0 && m[1] === 1 && link.asked) link.saved = true
      pass(() => ws.send(m))
    })
  })
  return {
    /** 지금까지 보낸 편집을 서버가 모두 저장했다 */
    saved: () => link.saved,
    hold: () => void (link.held = true),
    release: () => {
      link.held = false
      for (const send of queued.splice(0)) send()
    },
  }
}

// #312 끊긴 채 바꾼 서식이 봉인을 넘기면, 다시 연결된 길(옛 소켓이 살아 있어 100·106이 오든, 새 연결이 4409로 거절되든)과
// 관계없이 매번 「지난 페이지에 들어가지 않은 것이 있어요」로 센다. 소켓은 열린 채 틀만 묶여 있다가 온라인이 되는 순간 풀려, 옛 연결의
// 100·106과 online 사건의 새 연결(4409로 거절)이 경주한다(고치기 전에는 옛 연결을 바로 닫아 알림 없이 사라졌다).
// 폭은 이 흐름의 결과(알림 글)와 무관해(배치를 보는 단언이 없다) 1280 하나만 돈다(#437: 390 쪽 5판은 같은 단언의 되풀이였다).
for (const size of [{ name: '1280', viewport: { width: 1280, height: 800 } }]) {
  test.describe(`#312 오프라인 서식 → 봉인 → 온라인 (${size.name})`, () => {
    test.use({ viewport: size.viewport })
    for (let round = 1; round <= 5; round++) {
      test(`${round}번째: 「지난 페이지에 들어가지 않은 것이 있어요」`, async ({ page }) => {
        const hour = (new Date().getUTCHours() + 9) % 24
        test.skip(hour === 0, 'KST 0시대에는 지난 봉인 시각을 고를 수 없다')
        const link = await withHeldSocket(page)
        await openNote(page)
        // 맞춰진 뒤의 편집이라야 저장 확인(sync step1)이 따라간다
        await expect(page.locator('.connection-pill')).toContainText('실시간 연결됨 · 자동 저장')
        const vp = (await page.locator('.page-viewport').boundingBox())!
        await page.keyboard.press('t')
        await page.mouse.click(vp.x + vp.width / 2, vp.y + vp.height / 3)
        await expect(page.locator('.page-frame [contenteditable="true"]')).toBeFocused()
        await page.keyboard.insertText('hello')
        await expect(page.locator('.page-frame')).toContainText('hello')
        await page.keyboard.press('Escape')
        await page.getByRole('button', { name: /글 상자 옮기기/ }).click()
        const italic = page.getByRole('button', { name: '기울임' })
        await expect(italic).toHaveAttribute('aria-pressed', 'false')
        const noteId = new URL(page.url()).pathname.split('/')[2]
        const csrf = (await page.context().cookies()).find((c) => c.name === 'csrftoken')?.value ?? ''
        // 봉인 전에 받아 두고 아직 저장하지 않은 편집이 있으면 서버는 늦은 편집과 함께 봉인 전 것으로 저장한다(잃지 않는다)
        await expect.poll(link.saved, { intervals: [20] }).toBe(true)
        link.hold()
        await page.context().setOffline(true)
        await expect(page.locator('.connection-pill')).toContainText('오프라인')
        await italic.click()
        await expect(italic).toHaveAttribute('aria-pressed', 'true')
        // 이 탭이 오프라인인 동안 만든 사람의 다른 창에서 봉인한 것처럼 API로(브라우저 밖이라 오프라인과 무관하다)
        const sealed = await page.context().request.patch(`/api/notes/${noteId}`, { data: { sealHour: hour }, headers: { 'X-CSRFToken': csrf, Referer: page.url() } })
        expect(sealed.ok()).toBe(true)
        link.release()
        await page.context().setOffline(false)
        await expect(page.locator('.toast')).toHaveText(/새 페이지가 열렸어요.*지난 페이지에 들어가지 않은 것이 있어요/)
      })
    }
  })
}

// 재연결 행렬(리뷰 회귀 trc: 상태 14 × 끊김 4 × 폭 3)은 끊김 종류·폭과 무관하게 상태마다 결과가 같았다.
// 상태마다 대표 칸 하나(펜 누른 채만 끊김 둘)로 줄인다. 줄인 근거는 #344 진행 댓글의 표.

/** B가 펜으로 그을 자리(지면 위 왼쪽) */
const penAt = async (other: Page) => {
  const vp = (await other.locator('.page-viewport').boundingBox())!
  return (i: number) => ({ x: vp.x + 150 + i * 14, y: vp.y + 150 + i * 6 })
}

for (const how of ['off', 'bgoff'] as const) {
  test(`#344 끊김(${how}) 펜을 누른 채 끊겼다 이어진 뒤 떼면 다른 사람 화면에 그 획 하나가 온다`, async ({ page, request, baseURL }) => {
    const { other, drop, restore, seen } = await withDroppable(page, request, baseURL)
    // 처음 도구가 펜이다(눌린 펜을 다시 누르면 도구 창이 열려 긋기를 가로챈다)
    const at = await penAt(other)
    await other.mouse.move(at(0).x, at(0).y)
    await other.mouse.down()
    for (let i = 1; i <= 4; i++) await other.mouse.move(at(i).x, at(i).y)
    const cdp = how === 'bgoff' ? await other.context().newCDPSession(other) : undefined
    if (cdp) {
      // 뒤로 간 탭: 멈춘 채 망이 끊긴다
      await cdp.send('Page.setWebLifecycleState', { state: 'frozen' })
      await drop({ shown: false })
      await cdp.send('Page.setWebLifecycleState', { state: 'active' })
    } else {
      await drop()
      for (let i = 5; i <= 8; i++) await other.mouse.move(at(i).x, at(i).y)
    }
    await restore()
    for (let i = 9; i <= 10; i++) await other.mouse.move(at(i).x, at(i).y)
    await other.mouse.up()
    await expect.poll(() => seen.strokes(), FAST).toBe(1)
  })
}

test('#344 끊김 동안 글 상자에 쓰고 편집을 마친 뒤 이으면 다른 사람 화면에 그 글이 온다', async ({ page, request, baseURL }) => {
  const { other, drop, restore, seen } = await withDroppable(page, request, baseURL)
  await other.getByRole('button', { name: '글씨' }).click()
  const vp = (await other.locator('.page-viewport').boundingBox())!
  await other.mouse.click(vp.x + 200, vp.y + 200)
  await expect(other.getByRole('textbox', { name: '글 상자' })).toBeFocused()
  await other.keyboard.insertText('끌 상자')
  await expect.poll(() => seen.text(), FAST).toContain('끌 상자')
  await drop()
  await other.keyboard.insertText(' 더')
  // 도구를 바꾸면 편집을 마친다
  await other.getByRole('button', { name: /^펜/ }).first().click()
  await expect(other.locator('.textbox.is-focused')).toHaveCount(0)
  await restore()
  await expect.poll(() => seen.text(), FAST).toContain('끌 상자 더')
})

test('#344 끊긴 동안 그은 획을 이은 뒤 되돌리면 다른 사람 화면에서도 사라진다', async ({ page, request, baseURL }) => {
  const { other, drop, restore, seen } = await withDroppable(page, request, baseURL)
  const at = await penAt(other)
  await drop()
  await other.mouse.move(at(0).x, at(0).y)
  await other.mouse.down()
  for (let i = 1; i <= 6; i++) await other.mouse.move(at(i).x, at(i).y)
  await other.mouse.up()
  await restore()
  await expect.poll(() => seen.strokes(), FAST).toBe(1)
  await other.keyboard.press('Control+z')
  await expect.poll(() => seen.strokes(), FAST).toBe(0)
})

/** 혼자 있는 화면의 망을 끊었다 잇는다(화면이 끊김을 알아채고, 다시 붙을 때까지) */
async function blink(page: Page) {
  await page.context().setOffline(true)
  await expect(page.getByRole('button', { name: '오프라인 · 탭을 닫지 마세요. 다시 연결되면 맞춰져요' })).toBeVisible()
  await page.context().setOffline(false)
  await expect(page.locator('.connection-pill')).toContainText('실시간 연결됨')
}

test('#344 고른 글 상자는 끊겼다 이어져도 골라진 채다', async ({ page }) => {
  await openNote(page)
  await page.getByRole('button', { name: '글씨' }).click()
  const vp = (await page.locator('.page-viewport').boundingBox())!
  await page.mouse.click(vp.x + 200, vp.y + 200)
  await newBoxFocused(page)
  await page.keyboard.insertText('고를 상자')
  await page.getByRole('button', { name: '선택·이동' }).click()
  const box = page.locator('.textbox', { hasText: '고를 상자' })
  // 선택 도구에서는 지면이 누름을 받는다: 상자 자리를 누른다
  const b = (await box.boundingBox())!
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  await expect(box).toHaveClass(/is-picked/)
  await blink(page)
  await expect(box).toHaveClass(/is-picked/)
})

test('#344 열어 둔 참여자 창은 끊겼다 이어져도 열린 채다', async ({ page }) => {
  await openNote(page)
  await page.getByRole('button', { name: /^참여/ }).click()
  const popover = page.getByRole('dialog', { name: '참여자와 정원' })
  await expect(popover).toBeVisible()
  await blink(page)
  await expect(popover).toBeVisible()
})

// 리뷰 회귀 tq9 Q1: 다른 탭에서 로그아웃하면 열린 소켓은 그대로지만, 다시 이을 때 서버가 4401로 닫아 더 쓰지 못하게 막는다.
test('#344 다른 탭에서 로그아웃한 뒤 다시 이으면 노트를 막고 안내 화면을 띄운다', async ({ page }) => {
  // 로그아웃은 이 칸만의 세션을 닫는다(다른 칸과 겹치지 않는 계정)
  await openNote(page, { kakaoId: freshKakaoId() })
  const api = page.context().request
  const csrf = (await page.context().cookies()).find((c) => c.name === 'csrftoken')?.value ?? ''
  expect((await api.post('/auth/logout', { headers: { 'X-CSRFToken': csrf } })).status()).toBe(204)
  await expect(page.locator('.connection-pill')).toContainText('실시간 연결됨')
  await page.context().setOffline(true)
  await expect(page.getByRole('button', { name: '오프라인 · 탭을 닫지 마세요. 다시 연결되면 맞춰져요' })).toBeVisible()
  await page.context().setOffline(false)
  await expect(page.getByRole('alert')).toContainText('로그인이 풀렸어요')
  await expect(page.getByRole('link', { name: '카카오 로그인' })).toBeVisible()
  await expect(page.locator('.page-frame')).toHaveCount(0)
})
