import { expect, test, type Browser, type Page } from '@playwright/test'
import { openNote } from './helpers'

/** 서버가 한가할 때 보내는 빈 커서(consumers.KEEPALIVE: awareness, 길이 1, 0명) */
const KEEPALIVE = Buffer.from([1, 1, 0])

// #230 연결이 끊겼다 이어진 사람이 다른 사람의 「함께 있는 사람」에 몇 초 안에 돌아온다.
// 옛 연결은 서버가 끊긴 줄 모른 채 남는다(반쯤 열림). 20초 오프라인은 남의 화면 시계를 30초 넘겨 흉내 낸다
// (y-protocols는 30초 동안 소식이 없는 사람을 뺀다).

/** A(`page`)가 보는 노트에 B(`other`)가 들어온다. `cut`은 B의 망을 끊고 `restore`는 다시 잇는다. */
async function withDroppable(page: Page, browser: Browser, baseURL: string | undefined) {
  await page.clock.install()
  // A의 시계만 앞당기면 서버가 10초마다 보내는 빈 커서가 그 사이에 오지 못해, A의 연결도 말없이 죽은 것으로 보인다(#258).
  // 시계를 나눠 앞당기며 그 사이에 서버처럼 빈 커서를 넣는다.
  let toA: ((m: Buffer) => void) | undefined
  await page.routeWebSocket(/\/ws\/notes\//, (ws) => {
    ws.connectToServer()
    toA = (m) => ws.send(m)
  })
  const passOnA = async (ms: number) => {
    for (let left = ms; left > 0; left -= 10_000) {
      await page.clock.runFor(Math.min(left, 10_000))
      toA?.(KEEPALIVE)
      await page.evaluate(() => 0)
    }
  }
  await openNote(page)
  const noteId = new URL(page.url()).pathname.split('/')[2]

  const context = await browser.newContext({ baseURL })
  const other = await context.newPage()
  await other.clock.install()
  // 오프라인 동안 오가는 것을 끊고, 화면이 닫은 옛 연결은 서버에 알리지 않는다(서버 쪽은 열린 채 남는다).
  let offline = false
  let connections = 0
  await other.routeWebSocket(/\/ws\/notes\//, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((m) => !offline && server.send(m))
    server.onMessage((m) => !offline && ws.send(m))
    ws.onClose(() => {})
    server.onClose(() => {})
    connections++
  })
  await context.request.get('/auth/dev-login?kakao_id=9002&next=/api/me')
  await other.goto(`/note/${noteId}`)
  await other.locator('.page-frame').waitFor()
  const people = (n: number) => page.getByRole('group', { name: `함께 있는 사람 ${n}명` })
  await expect(people(2)).toBeVisible()

  /** B가 끊기고, A의 시계로 30초 넘게 지나 A의 목록에서 빠질 때까지 */
  const cut = async () => {
    await context.setOffline(true)
    offline = true
    await expect(other.getByText('오프라인 · 이 탭에서 다시 연결되면 맞춰져요')).toBeVisible()
    await passOnA(33_000)
    await expect(people(1)).toBeVisible()
  }
  const restore = async () => {
    offline = false
    await context.setOffline(false)
    await expect.poll(() => connections).toBe(2)
  }
  return { context, other, people, cut, restore }
}

test('#230 오프라인이었다 다시 연결되면, 옛 연결이 남아 있어도 다른 사람 목록에 곧 돌아온다', async ({ page, browser, baseURL }) => {
  const { context, people, cut, restore } = await withDroppable(page, browser, baseURL)
  await cut()
  await restore()
  await expect(people(2)).toBeVisible({ timeout: 1_500 })
  await context.close()
})

test('#240 글 상자를 고치는 중에 끊겼다 이어지면, 다른 사람 화면에 「이어 쓰는 중」이 다시 뜬다', async ({ page, browser, baseURL }) => {
  const { context, other, cut, restore } = await withDroppable(page, browser, baseURL)
  await other.getByRole('button', { name: '글씨' }).click()
  const viewport = (await other.locator('.page-viewport').boundingBox())!
  await other.mouse.click(viewport.x + 200, viewport.y + 200)
  await other.keyboard.insertText('이어')
  const editing = page.getByText(/이어 쓰는 중$/)
  await expect(editing).toBeVisible()

  await cut()
  await expect(editing).toBeHidden()
  await restore()
  // 초점은 상자에 그대로라 B는 아무것도 누르지 않는다
  await expect(editing).toBeVisible({ timeout: 1_500 })
  await context.close()
})

test('#242 빈 글 상자를 만든 채 끊겼다 이어져도 상자가 남고, 이어 친 글이 들어간다', async ({ page, browser, baseURL }) => {
  const { context, other, restore } = await withDroppable(page, browser, baseURL)
  // 들어올 때의 남은 빈 상자 정리(동기화 1.5초 뒤)를 먼저 지나 보낸다
  await other.clock.runFor(2_000)
  await other.getByRole('button', { name: '글씨' }).click()
  const viewport = (await other.locator('.page-viewport').boundingBox())!
  await other.mouse.click(viewport.x + 200, viewport.y + 200)
  const box = other.getByRole('textbox', { name: '글 상자' })
  await expect(box).toBeFocused()

  await context.setOffline(true)
  await expect(other.getByText('오프라인 · 이 탭에서 다시 연결되면 맞춰져요')).toBeVisible()
  await other.clock.runFor(5_000)
  await restore()
  await expect(other.getByText('오프라인 · 이 탭에서 다시 연결되면 맞춰져요')).toBeHidden()
  await other.clock.runFor(3_000)

  await expect(box).toBeFocused()
  await other.keyboard.type('rv')
  await expect(box).toHaveText('rv')
  await expect(page.locator('.page-frame')).toContainText('rv')
  await context.close()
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
  await expect(page.getByText('실시간 연결됨 · 자동 저장', { exact: true })).toBeVisible()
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
// 관계없이 매번 「1개는 저장되지 않았어요」로 센다. 소켓은 열린 채 틀만 묶여 있다가 온라인이 되는 순간 풀려, 옛 연결의
// 100·106과 online 사건의 새 연결(4409로 거절)이 경주한다(고치기 전에는 옛 연결을 바로 닫아 알림 없이 사라졌다).
for (const size of [
  { name: '1280', viewport: { width: 1280, height: 800 } },
  { name: '390', viewport: { width: 390, height: 844 } },
]) {
  test.describe(`#312 오프라인 서식 → 봉인 → 온라인 (${size.name})`, () => {
    test.use({ viewport: size.viewport })
    for (let round = 1; round <= 5; round++) {
      test(`${round}번째: 「1개는 저장되지 않았어요」`, async ({ page }) => {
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
        await expect(page.locator('.toast')).toHaveText(/새 페이지가 열렸어요.*장이 바뀌는 순간 1개는 저장되지 않았어요/)
      })
    }
  })
}
