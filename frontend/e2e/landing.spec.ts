import { expect, test } from '@playwright/test'

// #415-14 랜딩 3단계 카드의 한글은 낱말 중간(「긴 링/크가」)에서 줄이 바뀌지 않는다.
test.use({ viewport: { width: 390, height: 844 } })

test('390 랜딩 3단계 카드 글은 낱말 단위로 줄을 바꾼다', async ({ page }) => {
  await page.goto('/')
  for (const p of await page.locator('.how-card p:last-child').all()) {
    await expect(p).toHaveCSS('word-break', 'keep-all')
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
