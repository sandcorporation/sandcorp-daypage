import { expect, test, type Page } from '@playwright/test'
import { openNote } from './helpers'

// #452 폰: 손가락이 화면만 옮기는 동안에는 펜 도구를 든 채로도 글 상자를 두 번 두드려 읽을 만하게 키우고, 밖을 두드리면 되돌린다.
test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true })

const width = (page: Page) => page.locator('.page-frame').evaluate((el) => el.getBoundingClientRect().width)

test('360 화면 옮기기 중에 글 상자를 두 번 두드리면 커지고 밖을 두드리면 돌아온다', async ({ page }) => {
  await openNote(page)
  const fit = await width(page)
  await page.getByRole('button', { name: /^글씨/ }).tap()
  const frame = (await page.locator('.page-frame').boundingBox())!
  await page.touchscreen.tap(frame.x + 120, frame.y + 120)
  await page.keyboard.type('읽을 글')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^펜/ }).first().tap()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /손가락/ }).tap()
  const box = page.locator('[data-box-id]')
  await expect(box).toHaveText('읽을 글')
  await expect.poll(() => width(page)).toBeCloseTo(fit, 0)
  const at = (await box.boundingBox())!
  await page.touchscreen.tap(at.x + 10, at.y + at.height / 2)
  await page.touchscreen.tap(at.x + 10, at.y + at.height / 2)
  await expect.poll(() => width(page)).toBeGreaterThan(fit * 1.5)
  const view = (await page.locator('.page-viewport').boundingBox())!
  // 키운 상자는 화면 가운데에 있다: 그 아래 빈 종이
  await page.touchscreen.tap(view.x + view.width / 2, view.y + view.height * 0.75)
  await expect.poll(() => width(page)).toBeCloseTo(fit, 0)
})
