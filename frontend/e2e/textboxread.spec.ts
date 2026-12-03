import { expect, test, type Locator } from './fixtures'
import { frameScale, newBoxFocused, openNote } from './helpers'

// #443-11 폰에서는 맞춤 배율이 작아 새 글 상자의 32px 글이 화면에서 약 7px 이다. 고치는 동안만 읽히게 확대한다.
test.use({ viewport: { width: 390, height: 844 } })

/** 화면에 그려진 글자 크기(px) */
const shownFont = (box: Locator) =>
  box.evaluate((el: HTMLElement) => parseFloat(getComputedStyle(el).fontSize) * (el.getBoundingClientRect().width / el.offsetWidth))

test('#443-11 390 글 상자를 고치는 동안 글자가 14px 이상으로 가운데에 보이고, 마치면 앞 배율로 돌아온다', { tag: '@nightly' }, async ({ page }) => {
  const saved = await openNote(page)
  const before = await frameScale(page)
  const frame = (await page.locator('.page-frame').boundingBox())!
  await page.getByRole('button', { name: /^글씨/ }).first().tap()
  await page.touchscreen.tap(frame.x + frame.width / 2, frame.y + frame.height / 4)
  await newBoxFocused(page)
  const box = page.locator('.textbox.is-focused')
  await expect.poll(() => shownFont(box)).toBeGreaterThanOrEqual(14)
  await page.keyboard.insertText('one')
  await expect.poll(() => saved.boxes().length).toBe(1)
  // 상자의 글 시작이 화면 안에 있다
  await expect(box.locator('.textbox-editor')).toBeInViewport()
  // 문서의 글꼴 크기는 그대로다
  expect(await box.evaluate((el: HTMLElement) => el.style.fontSize)).toBe('32px')

  await page.getByRole('button', { name: /^펜/ }).first().tap()
  await expect(page.locator('.textbox.is-focused')).toHaveCount(0)
  await expect.poll(() => frameScale(page)).toBeCloseTo(before, 3)
})
