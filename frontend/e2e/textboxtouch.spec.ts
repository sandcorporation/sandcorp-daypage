import { expect, test } from '@playwright/test'
import { Hands, openNote, newBoxFocused } from './helpers'

// #326 태블릿 터치: ⠿ 손잡이는 누른 상자에만 뜨고, 그 손잡이로 건 서식은 그 상자에만 들어간다.
test.use({ viewport: { width: 820, height: 1180 } })

test('#326 820 터치: 상자 둘 중 누른 상자에만 ⠿가 뜨고, 그 ⠿로 건 굵게는 다른 상자에 들어가지 않는다', async ({ page }) => {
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
    test(`#337 ${width} 터치: 폭 손잡이를 손가락으로 끌면 그 상자의 폭이 바뀐다`, async ({ page }) => {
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
