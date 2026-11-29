import { expect, test, type Page } from '@playwright/test'
import * as Y from 'yjs'
import {
  caretAtEnd,
  createNote,
  editorFocusSettled,
  freshKakaoId,
  kstHour,
  newBoxFocused,
  openNote,
  sealNow,
  sealedPage,
  todayPage,
  watchNote,
  type Watcher,
} from './helpers'

// #373 봉인(장 넘김) 경계 회귀 칸. 봉인은 만든 사람이 새 페이지 시각을 지금 시로 바꾸는 바로 봉인이다(노트 하나에 한 번이라 칸마다 새 노트·새 계정).
// 판정은 서버에 저장된 앞 장(봉인한 장)과 새 장(지금 장)으로 한다. 원본 칸 → 이 칸 대조표는 PR #373 본문에 있다.
test.use({ viewport: { width: 1280, height: 800 } })
test.beforeEach(() => test.skip(kstHour() === 0, 'KST 0시대에는 지난 봉인 시각을 고를 수 없다'))

const noteIdOf = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const boxOf = (page: Page, text: string) => page.locator('.textbox', { hasText: text })
/** 화면이 새 장으로 바뀌었다(교체 알림: 새 페이지가 열렸어요 / 지난 페이지에 들어가지 않은 것이 있어요) */
const swapped = (page: Page) => expect(page.locator('.toast')).toHaveText(/새 페이지/)
const LOST = /지난 페이지에 들어가지 않은 것이 있어요/

/** 새 장에는 상자·손잡이·⠿·서식 막대·편집 중 모양이 없고, 초점이 편집기에 있지 않다 */
async function expectCleanNewPage(page: Page) {
  await expect(page.locator('.textbox')).toHaveCount(0)
  await expect(page.locator('.textbox-handle, .textbox-grip, .format-bar')).toHaveCount(0)
  expect(await page.evaluate(() => !!document.activeElement?.closest('.ProseMirror, .textbox'))).toBe(false)
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('')
}

/** 글씨 도구로 누른 자리에 새 상자를 만들고 글을 넣는다 */
async function writeBox(page: Page, saved: Awaited<ReturnType<typeof openNote>>, at: { x: number; y: number }, text: string, n: number) {
  await page.mouse.click(at.x, at.y)
  await newBoxFocused(page)
  await page.keyboard.insertText(text)
  await expect.poll(() => saved.boxes().length).toBe(n)
}

// #347·#334·#328 셋이 동시에 쓰는 중 봉인(0.05초마다 보냄): 획 둘·글자 하나.
// 화면 없이 Node Yjs 연결 셋으로 보낸다. 그은 획은 앞 장·새 장 어느 한 곳에 꼭 하나(사라진 획·헛것 0),
// PATCH 0.3초 넘게 전에 보낸 획·글자는 앞 장에 있고, 앞 장 글은 「hello + 친 글자의 앞부분」(구멍 없음)이다.
test('#347·#334·#328 셋이 0.05초마다 쓰는 중 바로 봉인: 사라진 획·글자 0, 0.3초 넘게 앞선 편집은 앞 장', async ({ request, playwright, baseURL }) => {
  const noteId = await createNote(request, { kakaoId: freshKakaoId(), memberLimit: 4 })
  const people: { w: Watcher; close: () => Promise<void> }[] = []
  for (let i = 0; i < 3; i++) {
    const ctx = await playwright.request.newContext({ baseURL })
    await ctx.get(`/auth/dev-login?kakao_id=${freshKakaoId()}&next=/api/me`)
    const w = await watchNote(ctx, noteId, baseURL!)
    people.push({ w, close: async () => (w.close(), await ctx.dispose()) })
  }
  const [a, b, c] = people.map((p) => p.w)
  // 글자 사람은 먼저 상자 hello를 둔다
  const para = new Y.XmlElement('paragraph')
  const line = new Y.XmlText('hello')
  c.doc.transact(() => {
    const m = new Y.Map<unknown>()
    for (const [k, v] of Object.entries({ x: 100, y: 100, width: 300, color: '#000000', fontSize: 20, author: 'c' })) m.set(k, v)
    const content = new Y.XmlFragment()
    content.insert(0, [para])
    para.insert(0, [line])
    m.set('content', content)
    c.doc.getMap('textboxes').set('box-c', m)
  })
  await expect.poll(async () => (await todayPage(request, noteId)).boxes.map((x) => x.text)).toEqual(['hello'])

  const sent: { who: 'a' | 'b'; id: string; at: number }[] = []
  const typed: { ch: string; at: number }[] = []
  let n = 0
  const tick = () => {
    n++
    for (const [who, w] of [['a', a], ['b', b]] as const) {
      if (!w.isOpen()) continue
      const id = `${who}-${n}`
      const m = new Y.Map<unknown>()
      for (const [k, v] of Object.entries({ tool: 'pen', color: '#000000', width: 2, points: [10 * n, 10, 10 * n + 5, 40], author: who, createdAt: Date.now() })) m.set(k, v)
      sent.push({ who, id, at: Date.now() })
      w.doc.getMap('strokes').set(id, m)
    }
    if (c.isOpen()) {
      const ch = String.fromCharCode(97 + (n % 26))
      typed.push({ ch, at: Date.now() })
      line.insert(line.length, ch)
    }
  }
  // eslint-disable-next-line no-restricted-globals -- 시간 대기가 아니다: 원본 칸의 「0.05초마다 보냄」 입력 박자다(기다리는 것은 아래 expect.poll)
  const timer = setInterval(tick, 50)
  try {
    await expect.poll(() => n, { intervals: [20] }).toBeGreaterThanOrEqual(8)
    const patchAt = await sealNow(request, noteId)
    const stopAt = n + 6
    await expect.poll(() => n, { intervals: [20] }).toBeGreaterThanOrEqual(stopAt)
    clearInterval(timer)

    // 봉인 직후에는 늦게 받은 편집이 몇 번에 걸쳐 합쳐진다: 보낸 획이 모두 어느 한 장에 들 때까지 기다린다
    let before: Awaited<ReturnType<typeof sealedPage>> | null = null
    let after: Awaited<ReturnType<typeof todayPage>> | null = null
    await expect
      .poll(
        async () => {
          before = await sealedPage(request, noteId)
          after = await todayPage(request, noteId)
          return before.strokes.length + after.strokes.length
        },
        { timeout: 1_500, intervals: [50, 100] },
      )
      .toBe(sent.length)
    const old = new Set(before!.strokes.map((s) => s.id))
    const fresh = new Set(after!.strokes.map((s) => s.id))
    for (const s of sent) expect(old.has(s.id) !== fresh.has(s.id), `${s.id}: 앞 장 ${old.has(s.id)} · 새 장 ${fresh.has(s.id)}`).toBe(true)
    for (const s of sent.filter((s) => s.at < patchAt - 300)) expect(old.has(s.id), `${s.id}는 PATCH ${patchAt - s.at}ms 전`).toBe(true)
    // 두 사람 모두 봉인을 걸쳐 그었다
    for (const who of ['a', 'b']) expect(sent.filter((s) => s.who === who).length).toBeGreaterThan(8)

    const text = before!.boxes.find((x) => x.id === 'box-c')!.text
    const all = 'hello' + typed.map((t) => t.ch).join('')
    expect(all.startsWith(text), `앞 장 글 ${text}`).toBe(true)
    expect(text.length - 5).toBeGreaterThanOrEqual(typed.filter((t) => t.at < patchAt - 300).length)
    // 앞 장의 상자에 친 글자는 새 장으로 옮겨지지 않는다(버리고 알린다)
    expect(after!.boxes).toEqual([])
  } finally {
    clearInterval(timer)
    for (const p of people) await p.close()
  }
})

// #343·#325 × 봉인: 상자 A에 쓰다가 다른 상자 B의 손잡이를 눌러 편집을 마친 직후 봉인.
// 앞 장 A에는 누르기 전 친 글이 모두 있고 B는 그대로, 새 장은 깨끗하고 교체 뒤 친 글자는 어느 상자에도 들지 않는다.
test('#343·#325 A에 쓰다 B의 폭 손잡이를 누른 직후 바로 봉인: 앞 장 A·B 그대로, 교체 뒤 친 글자는 어디에도 없다', async ({ page }) => {
  const saved = await openNote(page, { kakaoId: freshKakaoId() })
  const frame = (await page.locator('.page-frame').boundingBox())!
  await page.keyboard.press('t')
  await writeBox(page, saved, { x: frame.x + frame.width * 0.6, y: frame.y + 200 }, 'bbb', 1)
  await writeBox(page, saved, { x: frame.x + frame.width * 0.3, y: frame.y + 350 }, 'hello', 2)
  await page.keyboard.type('abc')
  await boxOf(page, 'bbb').hover()
  await boxOf(page, 'bbb').getByRole('separator', { name: '글 상자 폭 조절' }).click()
  // 끌지 않고 누른 B의 폭 손잡이는 B 편집기로 간다(#383): A 편집은 끝났다
  await expect(boxOf(page, 'hello')).not.toHaveClass(/is-focused/)
  await expect(boxOf(page, 'bbb').locator('.textbox-editor')).toBeFocused()
  await sealNow(page.context().request, noteIdOf(page))
  await swapped(page)
  await expectCleanNewPage(page)
  await page.keyboard.type('Z')
  const old = await sealedPage(page.context().request, noteIdOf(page))
  expect(old.boxes.map((x) => x.text).sort()).toEqual(['bbb', 'helloabc'])
  expect((await todayPage(page.context().request, noteIdOf(page))).boxes).toEqual([])
})

// #358 × 봉인: 키보드로 고른 끝 낱말에 Ctrl+B를 누르자마자 봉인. 앞 장에 그 낱말 전체가 굵게 들거나(아니면 저장 안 됨 알림),
// 새 장에는 상자·선택·막대가 없고 이어 친 Z는 어디에도 들지 않는다.
test('#358 고른 낱말에 Ctrl+B 직후 바로 봉인: 앞 장에 굵게(아니면 알림), 새 장 선택·막대 0, 이어 친 글자 헛것 0', async ({ page }) => {
  const saved = await openNote(page, { kakaoId: freshKakaoId() })
  const frame = (await page.locator('.page-frame').boundingBox())!
  await page.keyboard.press('t')
  await writeBox(page, saved, { x: frame.x + frame.width * 0.3, y: frame.y + 200 }, 'hello world', 1)
  const editor = page.getByRole('textbox', { name: '글 상자' })
  await editor.click()
  await editorFocusSettled(page)
  await page.keyboard.press('End')
  await expect.poll(() => caretAtEnd(page)).toBe(true)
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Control+b')
  await sealNow(page.context().request, noteIdOf(page))
  await swapped(page)
  await expectCleanNewPage(page)
  await page.keyboard.type('Z')
  const old = await sealedPage(page.context().request, noteIdOf(page))
  expect(old.boxes).toHaveLength(1)
  if (!/<bold>world<\/bold>/.test(old.boxes[0].html)) await expect(page.locator('.toast')).toHaveText(LOST)
  expect(old.boxes[0].text).toBe('hello world')
  expect((await todayPage(page.context().request, noteIdOf(page))).boxes).toEqual([])
})

// #318·#322·#336·#301 × 봉인: 고른 범위로 키보드 서식 막대를 연 채(초점 막대) 바로 봉인.
// 교체 뒤 막대·편집 중 모양이 남지 않는다. 쓰던 중이었으니 교체 직후 글자 키는 붙들고 Tab 뒤에 단축키로 간다. 새 장 새 상자(접힌 커서)에서 막대로 건 색은 앞 장에서 고른 범위가 새지 않고 상자 전체에 걸린다.
test('#318·#336 고른 범위로 서식 막대를 연 채 바로 봉인: 막대가 닫히고 E는 Tab 뒤에 지우개, 새 장 상자의 색은 글 전체에 걸린다', async ({ page }) => {
  const saved = await openNote(page, { kakaoId: freshKakaoId() })
  const frame = (await page.locator('.page-frame').boundingBox())!
  await page.keyboard.press('t')
  await writeBox(page, saved, { x: frame.x + frame.width * 0.3, y: frame.y + 200 }, 'hello world', 1)
  await page.keyboard.press('End')
  await expect.poll(() => caretAtEnd(page)).toBe(true)
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  const bar = page.locator('.format-bar')
  await expect(bar.getByRole('button', { name: '굵게' })).toBeFocused()
  await sealNow(page.context().request, noteIdOf(page))
  await swapped(page)
  await expectCleanNewPage(page)
  // 앞 장에서 쓰던 중이었으니 교체 직후 글자 키는 붙들어 단축키로 보내지 않고(useTypingHold), Tab 뒤에는 단축키로 간다
  await page.keyboard.press('e')
  await expect(page.getByRole('button', { name: /^글씨/ }).first()).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Tab')
  await page.keyboard.press('e')
  await expect(page.getByRole('button', { name: /^지우개/ }).first()).toHaveAttribute('aria-pressed', 'true')

  await page.keyboard.press('t')
  await writeBox(page, saved, { x: frame.x + frame.width * 0.3, y: frame.y + 300 }, 'fresh', 2)
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await expect(bar.getByRole('button', { name: '굵게' })).toBeFocused()
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: /^글자 색:/ })).toBeFocused()
  await page.keyboard.press('Enter')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '글자 색 주황' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: '글 상자' }).locator('span[style*="color"]')).toHaveText('fresh')
  expect((await sealedPage(page.context().request, noteIdOf(page))).boxes.map((x) => x.text)).toEqual(['hello world'])
})

// #309·#316 × 봉인: 굵게 한 상자를 두고 바로 봉인 → 새 장에서 상자를 만들어 쓰고 편집기 안 Ctrl+Z·Shift+Ctrl+Z를 여러 번.
// 되돌리기는 새 장 안에서만 돈다: 앞 장 상자를 건드리지 않고, 앞 장 글이 새 장에 나타나지 않으며, 오류가 없다.
test('#309·#316 굵게 한 뒤 바로 봉인하고 새 장에서 Ctrl+Z·Shift+Ctrl+Z 7번: 앞 장 그대로, 새 장에 앞 장 글이 돌아오지 않는다', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const saved = await openNote(page, { kakaoId: freshKakaoId() })
  const frame = (await page.locator('.page-frame').boundingBox())!
  await page.keyboard.press('t')
  await writeBox(page, saved, { x: frame.x + frame.width * 0.3, y: frame.y + 200 }, 'hello', 1)
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+b')
  await expect(page.getByRole('textbox', { name: '글 상자' }).locator('strong')).toHaveText('hello')
  await page.keyboard.press('End')
  await page.keyboard.insertText(' more')
  await expect.poll(async () => (await todayPage(page.context().request, noteIdOf(page))).boxes[0]?.text).toBe('hello more')
  await sealNow(page.context().request, noteIdOf(page))
  await swapped(page)
  await expectCleanNewPage(page)

  await page.keyboard.press('t')
  await writeBox(page, saved, { x: frame.x + frame.width * 0.3, y: frame.y + 300 }, 'fresh', 2)
  await page.keyboard.press('Control+i')
  for (let i = 0; i < 7; i++) await page.keyboard.press('Control+z')
  for (let i = 0; i < 7; i++) await page.keyboard.press('Shift+Control+z')
  await expect(page.locator('.textbox', { hasText: 'hello' })).toHaveCount(0)
  const old = await sealedPage(page.context().request, noteIdOf(page))
  expect(old.boxes.map((x) => x.html)).toEqual([expect.stringMatching(/^<paragraph><bold>hello( more)?<\/bold>( more)?<\/paragraph>$/)])
  expect(old.boxes[0].text).toBe('hello more')
  expect((await todayPage(page.context().request, noteIdOf(page))).boxes.map((x) => x.text).join('')).not.toContain('hello')
  expect(errors).toEqual([])
})

// #349·#360 × 봉인: 상자 손잡이를 누른 채 끄는 중 바로 봉인하고 교체 뒤에 놓는다.
// 끌던 폭·자리는 앞 장에 들지 않고(원래 그대로), 새 장에는 누른 채로도 놓은 뒤에도 상자·손잡이가 생기지 않는다.
// 폭 손잡이는 장 오른쪽 끝에 닿은 상자(#360 edge)로, ⠿는 그냥 상자로 끈다. 맞붙은 P의 폭 손잡이(#349)는 같은 「폭 손잡이 누른 채」라 edge 하나로 줄였다.
for (const handle of ['폭 손잡이', '⠿'] as const) {
  test(`#349·#360 ${handle}를 누른 채 끄는 중 바로 봉인하고 교체 뒤 놓으면 앞 장 상자는 그대로, 새 장 상자·손잡이 0`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const saved = await openNote(page, { kakaoId: freshKakaoId() })
    await page.addStyleTag({ content: '.textbox-grip, .textbox-handle { transition: none !important }' })
    const frame = (await page.locator('.page-frame').boundingBox())!
    const view = (await page.locator('.page-viewport').boundingBox())!
    await page.keyboard.press('t')
    const x = handle === '폭 손잡이' ? Math.min(frame.x + frame.width, view.x + view.width) - (240 * frame.width) / 1600 : frame.x + frame.width * 0.3
    await writeBox(page, saved, { x, y: Math.max(frame.y, view.y) + view.height / 3 }, 'edge', 1)
    const box = page.locator('.textbox.is-focused')
    const target =
      handle === '폭 손잡이' ? box.getByRole('separator', { name: '글 상자 폭 조절' }) : box.getByRole('button', { name: /글 상자 옮기기/ })
    await expect(target).toBeVisible()
    await expect.poll(async () => (await todayPage(page.context().request, noteIdOf(page))).boxes.map((b) => b.text)).toEqual(['edge'])
    const [before] = (await todayPage(page.context().request, noteIdOf(page))).boxes
    const h = (await target.boundingBox())!
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
    await page.mouse.down()
    await page.mouse.move(h.x + h.width / 2 - 40, h.y + h.height / 2 + (handle === '⠿' ? 40 : 0), { steps: 3 })
    await sealNow(page.context().request, noteIdOf(page))
    await swapped(page)
    await expectCleanNewPage(page)
    await page.mouse.move(h.x + h.width / 2 - 60, h.y + h.height / 2 + (handle === '⠿' ? 60 : 0), { steps: 2 })
    await page.mouse.up()
    await expectCleanNewPage(page)
    const old = await sealedPage(page.context().request, noteIdOf(page))
    expect(old.boxes).toEqual([{ ...before }])
    expect((await todayPage(page.context().request, noteIdOf(page))).boxes).toEqual([])
    expect(errors).toEqual([])
  })
}
