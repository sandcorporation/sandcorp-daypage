import { expect, test, type Page } from './fixtures'
import { nightlyFor } from './nightly'
import { Hands, newBoxFocused, nextFrames, openNote, zoomPercent } from './helpers'

// #326 태블릿 터치: ⠿ 손잡이는 누른 상자에만 뜨고, 그 손잡이로 건 서식은 그 상자에만 들어간다.
test.use({ viewport: { width: 820, height: 1180 } })

test('#326 820 터치: 상자 둘 중 누른 상자에만 ⠿가 뜨고, 그 ⠿로 건 굵게는 다른 상자에 들어가지 않는다', { tag: '@nightly' }, async ({ page }) => {
  const saved = await openNote(page)
  // 숨길 때 늦추는 전환(마우스가 잠깐 벗어날 때를 위한 0.5초)은 기다리지 않는다
  await page.addStyleTag({ content: '.textbox-grip, .textbox-handle { transition: none !important }' })
  const frame = (await page.locator('.page-frame').boundingBox())!
  await page.getByRole('button', { name: /^글씨/ }).first().tap()
  await page.touchscreen.tap(frame.x + frame.width / 4, frame.y + frame.height / 4)
  await newBoxFocused(page)
  await page.keyboard.insertText('one')
  await expect.poll(() => saved.boxes().length).toBe(1)
  await page.touchscreen.tap(frame.x + frame.width / 4, frame.y + frame.height / 2)
  await newBoxFocused(page)
  await page.keyboard.insertText('two')
  await expect.poll(() => saved.boxes().length).toBe(2)

  const one = page.locator('.textbox', { hasText: 'one' })
  const two = page.locator('.textbox', { hasText: 'two' })
  const gripOf = (box: typeof one) => box.getByRole('button', { name: /글 상자 옮기기/ })
  await expect(gripOf(two)).toBeVisible()
  await expect(gripOf(one)).toBeHidden()

  await one.locator('.textbox-editor').tap()
  await expect(gripOf(one)).toBeVisible()
  await expect(gripOf(two)).toBeHidden()

  await gripOf(one).tap()
  await page.getByRole('button', { name: '굵게' }).tap()
  await expect(one.locator('.textbox-editor strong')).toHaveText('one')
  await expect(two.locator('.textbox-editor strong')).toHaveCount(0)
})

// #337 터치로 폭 손잡이를 끌면 폭이 바뀐다: 손잡이 가운데를 손가락으로 잡아 끈다(글 영역에 터치를 빼앗기지 않는다).
for (const width of [820, 390]) {
  test.describe(`${width}`, () => {
    test.use({ viewport: { width, height: width === 820 ? 1180 : 844 } })
    test(`#337 ${width} 터치: 폭 손잡이를 손가락으로 끌면 그 상자의 폭이 바뀐다`, nightlyFor(width), async ({ page }) => {
      await openNote(page)
      await page.addStyleTag({ content: '.textbox-grip, .textbox-handle { transition: none !important }' })
      const hands = await Hands.on(page)
      const frame = (await page.locator('.page-frame').boundingBox())!
      await page.getByRole('button', { name: /^글씨/ }).first().tap()
      await hands.fingerTap({ x: frame.x + frame.width / 4, y: frame.y + frame.height / 4 })
      await page.keyboard.insertText('two')
      await hands.fingerTap({ x: frame.x + frame.width / 4, y: frame.y + frame.height / 4 - 50 })
      await page.keyboard.insertText('one')
      const one = page.locator('.textbox', { hasText: 'one' })
      const two = page.locator('.textbox', { hasText: 'two' })
      const handle = one.getByRole('separator', { name: '글 상자 폭 조절' })
      await expect(handle).toBeVisible()
      await expect(two.getByRole('separator', { name: '글 상자 폭 조절' })).toBeHidden()
      const widthOf = async (box: typeof one) => (await box.boundingBox())!.width
      const [oneBefore, twoBefore] = [await widthOf(one), await widthOf(two)]
      // 보이는 손잡이 가운데를 잡는다(곁의 글이 터치를 가져가지 않는다)
      const h = (await handle.boundingBox())!
      const from = { x: h.x + h.width / 2, y: h.y + h.height / 2 }
      await hands.fingerDrag(from, { x: from.x - 40, y: from.y }, 6)
      await expect.poll(() => widthOf(one)).toBeLessThan(oneBefore - 20)
      expect(await widthOf(two)).toBe(twoBefore)
      // 보이는 손잡이 바깥(누르는 영역)을 잡아도 끈다
      const narrowed = await widthOf(one)
      const h2 = (await handle.boundingBox())!
      const outer = { x: h2.x + h2.width + 12, y: h2.y + h2.height / 2 }
      await hands.fingerDrag(outer, { x: outer.x + 40, y: outer.y }, 6)
      await expect.poll(() => widthOf(one)).toBeGreaterThan(narrowed + 20)
    })
  })
}

// #357 펜을 쓴 뒤(손가락은 화면만 옮긴다) 손가락으로 폭 손잡이·⠿를 끌면 보기(맞춤·180° 돌림·200% 확대)와 상관없이
// 화면만 옮기고 상자는 그대로다. 고치기 전에는 돌림·확대에서 화면이 끌리며 폭이 거꾸로(줄이려는데 늘어) 바뀌었다.
test.describe('#357 펜 감지 뒤 손가락 × 손잡이', () => {
  test.use({ viewport: { width: 1180, height: 820 } })
  const views: [string, (page: Page) => Promise<void>][] = [
    ['맞춤', async () => {}],
    // 90°: 화면 세로 스크롤이 장 가로가 되어, 고치기 전에는 손가락을 따라 화면이 움직인 만큼 폭이 바뀌었다
    ['90° 돌림', async (page) => {
      await page.keyboard.press('r')
    }],
    ['180° 돌림', async (page) => {
      await page.keyboard.press('r')
      await page.keyboard.press('r')
    }],
    ['200% 확대', async (page) => {
      // 키는 왕복을 기다리지 않고 한꺼번에 보낸다(시험 시간 한도). 최대 배율(200%)에서 더 누르면 그대로다
      await Promise.all(Array.from({ length: 6 }, () => page.keyboard.press('Equal')))
      await expect.poll(() => zoomPercent(page)).toBe(200)
    }],
  ]
  for (const [name, setView] of views) {
    test(`${name}: 폭 손잡이·⠿를 손가락으로 끌어도 폭·자리는 그대로다`, { tag: '@nightly' }, async ({ page }) => {
      const saved = await openNote(page)
      await page.addStyleTag({ content: '.textbox-grip, .textbox-handle { transition: none !important }' })
      const hands = await Hands.on(page)
      await setView(page)
      const vp = (await page.locator('.page-viewport').boundingBox())!
      const at = (fx: number, fy: number) => ({ x: vp.x + vp.width * fx, y: vp.y + vp.height * fy })
      // 펜 획 하나: 이제 손가락은 화면만 옮긴다
      await hands.penStroke([0, 1, 2, 3].map((i) => ({ ...at(0.3 + i * 0.02, 0.7) })))
      await expect.poll(() => saved.strokes().length).toBe(1)
      await page.getByRole('button', { name: /^글씨/ }).first().tap()
      await page.mouse.click(at(0.35, 0.4).x, at(0.35, 0.4).y)
      await newBoxFocused(page)
      await page.keyboard.insertText('one')
      await expect.poll(() => saved.boxes().length).toBe(1)
      const box = page.locator('.textbox', { hasText: 'one' })
      const widthOf = () => box.evaluate((el) => (el as HTMLElement).style.width)
      const scrollOf = () => page.locator('.page-viewport').evaluate((el) => ({ x: el.scrollLeft, y: el.scrollTop }))
      const width = await widthOf()
      const [{ x, y }] = saved.boxes()

      const grip = box.getByRole('button', { name: /글 상자 옮기기/ })
      const handle = box.getByRole('separator', { name: '글 상자 폭 조절' })
      await expect(grip).toBeVisible()
      await expect(handle).toBeAttached()
      // 상자 안쪽(폭을 줄이는 쪽)은 화면에서 ⠿가 있는 쪽이다(돌리면 화면 방향이 바뀐다)
      const inward = Math.sign((await grip.boundingBox())!.x - (await handle.boundingBox())!.x) || -1
      const before = await scrollOf()

      // 폭 손잡이를 줄이는 쪽으로 끌어도 폭은 그대로다. 확대하면 상자가 화면 밖으로 넘치니 손잡이를 화면 안으로 들인다
      await handle.scrollIntoViewIfNeeded()
      const scrolled = await scrollOf()
      const h = (await handle.boundingBox())!
      const hc = { x: h.x + h.width / 2, y: h.y + h.height / 2 }
      await hands.fingerDrag(hc, { x: hc.x + inward * 60, y: hc.y + 30 }, 6)
      await nextFrames(page)
      expect(await widthOf()).toBe(width)
      // 화면을 옮길 자리가 있는 보기(확대)에서는 손가락이 화면을 옮겼다
      if (name === '200% 확대') expect(await scrollOf()).not.toEqual(scrolled)

      // ⠿를 끌어도 상자는 그대로다. 화면을 처음 자리로 돌려 ⠿를 다시 보이게 한다(보이는 곳 밖의 ⠿는 그리지 않는다)
      await page.locator('.page-viewport').evaluate((el, p) => el.scrollTo(p.x, p.y), before)
      await expect(grip).toBeVisible()
      const g = (await grip.boundingBox())!
      const gc = { x: g.x + g.width / 2, y: g.y + g.height / 2 }
      await hands.fingerDrag(gc, { x: gc.x + 50, y: gc.y + 40 }, 6)
      await nextFrames(page)
      expect(await widthOf()).toBe(width)
      expect(saved.boxes()).toEqual([{ id: expect.any(String), x, y }])
    })
  }
})
