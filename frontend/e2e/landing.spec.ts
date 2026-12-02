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

// #420-10 #420-11 좁은 폰(360)에서도 머리는 한 줄이고, 견본 종이의 글·동그라미·형광펜·이름표가 같은 비율로 줄어 어긋나지 않는다.
for (const width of [360, 390]) {
  test(`${width} 랜딩 머리는 한 줄이고 견본 종이는 폭에 맞춰 통째로 줄어든다`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/')
    const header = (await page.locator('.home-header').boundingBox())!
    expect(header.height).toBeLessThan(90)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const link = (await page.getByRole('link', { name: '카카오 로그인' }).boundingBox())!
    expect(link.x + link.width).toBeLessThanOrEqual(width)
    const body = page.locator('.landing-sheet-body')
    await body.scrollIntoViewIfNeeded()
    // 폭에 맞춘 비율: 몸통 높이 = 폭 × 340/440(종이가 살짝 기울어 있어 레이아웃 크기로 잰다), 이름표도 몸통 안에 있다
    const size = await body.evaluate((el) => ({ w: parseFloat(getComputedStyle(el).width), h: parseFloat(getComputedStyle(el).height) }))
    expect(Math.abs(size.h - (size.w * 340) / 440)).toBeLessThan(1.5)
    const b = (await body.boundingBox())!
    for (const cursor of await page.locator('.landing-cursor').all()) {
      const c = (await cursor.boundingBox())!
      expect(c.x).toBeGreaterThanOrEqual(b.x - 6)
      expect(c.x + c.width).toBeLessThanOrEqual(b.x + b.width + 6)
      expect(c.y + c.height).toBeLessThanOrEqual(b.y + b.height + 6)
    }
    await page.locator('.landing-art').screenshot({ path: testInfo.outputPath(`landing-sheet-${width}.png`) })
  })
}
