import { expect, test } from '@playwright/test'
import { openNote } from './helpers'

// #326 태블릿 터치: ⠿ 손잡이는 누른 상자에만 뜨고, 그 손잡이로 건 서식은 그 상자에만 들어간다.
test.use({ viewport: { width: 820, height: 1180 } })

test('#326 820 터치: 상자 둘 중 누른 상자에만 ⠿가 뜨고, 그 ⠿로 건 굵게는 다른 상자에 들어가지 않는다', async ({ page }) => {
  const saved = await openNote(page)
  // 숨길 때 늦추는 전환(마우스가 잠깐 벗어날 때를 위한 0.5초)은 기다리지 않는다
  await page.addStyleTag({ content: '.textbox-grip, .textbox-handle { transition: none !important }' })
  const frame = (await page.locator('.page-frame').boundingBox())!
  await page.getByRole('button', { name: /^글씨/ }).first().tap()
  await page.touchscreen.tap(frame.x + frame.width / 4, frame.y + frame.height / 4)
  await page.keyboard.insertText('one')
  await expect.poll(() => saved.boxes().length).toBe(1)
  await page.touchscreen.tap(frame.x + frame.width / 4, frame.y + frame.height / 2)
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
