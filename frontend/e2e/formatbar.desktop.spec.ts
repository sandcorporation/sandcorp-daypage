import { expect, test, type Page } from '@playwright/test'
import { openNote, zoomIn } from './helpers'

// #291 글자 서식 막대: 바닥에 떠 있는 칩·보기 칸에 가리지 않고, 키보드로 닿고, 편집 중 Shift+화살표는 글을 고른다.

type Rect = { left: number; top: number; right: number; bottom: number }
const overlaps = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** 지면을 키워 스크롤되게 하고, 보이는 지면 가운데에 글 상자 하나를 만든다. */
async function makeBox(page: Page) {
  const saved = await openNote(page)
  await zoomIn(page)
  await page.locator('.page-viewport').evaluate((el) => (el.scrollTop = (el.scrollHeight - el.clientHeight) / 2))
  const vp = (await page.locator('.page-viewport').boundingBox())!
  await page.keyboard.press('t')
  await page.mouse.click(vp.x + vp.width / 2, vp.y + vp.height / 3)
  await page.keyboard.insertText('hello world')
  await expect.poll(() => saved.boxes().length).toBe(1)
}

/**
 * 상자를 바닥 칩·보기 칸 높이로 내려 둔다(옮기기 손잡이는 칩 사이로 보이는 자리). 서식 막대가 칩·보기 칸에 걸리는 자리다.
 * 폭이 좁아 칩 줄이 손잡이를 덮으면 칩 바로 위에 둔다.
 */
async function boxAtFloor(page: Page) {
  await makeBox(page)
  await page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>('.page-viewport')!
    const top = () => document.querySelector('.textbox')!.getBoundingClientRect()
    const floor = Math.min(...[...document.querySelectorAll('.bottom-area > *')].map((e) => e.getBoundingClientRect().top))
    viewport.scrollTop -= floor + 8 - top().top
    const grip = document.querySelector('.textbox-grip')!
    const g = grip.getBoundingClientRect()
    if (!grip.contains(document.elementFromPoint(g.left + g.width / 2, g.top + g.height / 2))) {
      viewport.scrollTop -= floor - 4 - top().bottom
    }
  })
}

/** 서식 막대의 단추가 모두 눌리는지(다른 것에 덮이지 않았는지)와, 떠 있는 것과 겹치지 않는지 */
async function barIsClear(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector('.format-bar')!
    const r = bar.getBoundingClientRect()
    const floating = [...document.querySelectorAll('.bottom-area > *, .toolbar')].map((e) => e.getBoundingClientRect())
    const covered = [...bar.querySelectorAll('button')].filter((b) => {
      const br = b.getBoundingClientRect()
      const hit = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2)
      return !hit || !b.contains(hit)
    })
    return { rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, floating, covered: covered.length }
  })
}

const SIZES = [
  { name: '1280', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  { name: '640x400', viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 }, // 1280×800을 200%로 키운 화면
  { name: '390', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 },
  { name: '375', viewport: { width: 375, height: 667 }, deviceScaleFactor: 2 },
]

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: size.viewport, deviceScaleFactor: size.deviceScaleFactor })

    test(`#291 ${size.name}: 바닥 칩 높이의 상자에서 연 서식 막대는 칩·보기 칸·도구 막대에 가리지 않는다`, async ({ page }) => {
      await boxAtFloor(page)
      await page.getByRole('button', { name: /글 상자 옮기기/ }).click()
      await page.getByRole('toolbar', { name: '글자 서식' }).waitFor()
      const { rect, floating, covered } = await barIsClear(page)
      await page.screenshot({ path: `test-results/shots-291/${size.name}.png` })
      expect(covered).toBe(0)
      for (const f of floating) expect(overlaps(rect, f)).toBe(false)
    })
  })
}

test('#291 키보드로 연 서식 막대: 첫 단추로 초점, Tab으로 다음 단추, Esc로 닫으면 글 상자로 돌아온다', async ({ page }) => {
  await makeBox(page)
  await page.getByRole('button', { name: /글 상자 옮기기/ }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '굵게' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '기울임' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('toolbar', { name: '글자 서식' })).toBeHidden()
  await expect(page.getByRole('textbox', { name: '글 상자' })).toBeFocused()
})

test('#291 글 상자 안에서 Shift+화살표·Shift+Home은 글 일부를 고른다(상자를 옮기지 않는다)', async ({ page }) => {
  await makeBox(page)
  await page.getByRole('textbox', { name: '글 상자' }).click()
  await page.keyboard.press('End')
  const before = await page.locator('.textbox').boundingBox()
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('world')
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('hello world')
  expect(await page.locator('.textbox').boundingBox()).toEqual(before)
})

// #294 폰 터치(390·375·412): 맞추기·작은 배율에서 지면 왼쪽·가운데·오른쪽의 상자에서 연 막대의 단추가 모두 화면 안에 있다.
/** 막대 단추 가운데 화면(창과 지면 보이는 칸) 밖으로 나간 수 */
function buttonsOutside(page: Page) {
  return page.evaluate(() => {
    const vp = document.querySelector('.page-viewport')!.getBoundingClientRect()
    const left = Math.max(0, vp.left)
    const right = Math.min(window.innerWidth, vp.right)
    return [...document.querySelectorAll('.format-bar button')].filter((b) => {
      const r = b.getBoundingClientRect()
      return r.left < left || r.right > right || r.top < 0 || r.bottom > window.innerHeight
    }).length
  })
}

const PHONES = [
  { width: 390, height: 844 },
  { width: 375, height: 667 },
  { width: 412, height: 915 },
]

for (const viewport of PHONES) {
  test.describe(`폰 터치 ${viewport.width}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })

    // 상자를 만들 자리: 지면 폭에 대한 비율
    for (const at of [0.04, 0.4, 0.8]) {
      test(`#294 ${viewport.width} 맞추기 배율, 지면 ${at} 자리의 상자: 서식 막대 단추가 모두 화면 안`, async ({ page }) => {
        const saved = await openNote(page)
        const frame = (await page.locator('.page-frame').boundingBox())!
        await page.getByRole('button', { name: /^글씨/ }).first().tap()
        await page.touchscreen.tap(frame.x + frame.width * at, frame.y + frame.height / 3)
        await page.keyboard.insertText('hello')
        await expect.poll(() => saved.boxes().length).toBe(1)
        await page.getByRole('button', { name: /글 상자 옮기기/ }).tap()
        await page.getByRole('toolbar', { name: '글자 서식' }).waitFor()
        await page.screenshot({ path: `test-results/shots-294/${viewport.width}-${at}.png` })
        expect(await buttonsOutside(page)).toBe(0)
        expect((await barIsClear(page)).covered).toBe(0)
      })
    }
  })
}
