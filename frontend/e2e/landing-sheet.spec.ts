import { expect, type Locator, test } from '@playwright/test'

// #423 랜딩 견본 종이는 어느 폭에서나 종이 줄·글·형광펜·동그라미가 한 좌표계로 맞는다. 한 폭만 보면 회귀를 놓친다.
const box = async (l: Locator) => (await l.boundingBox())!

for (const width of [360, 390, 768, 1280]) {
  test(`#423 ${width} 견본 종이: 형광펜은 「(우유, 계란)」 위, 체크는 동그라미 안, 줄 간격은 글줄 높이`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/')
    // 기울인 종이의 상자는 가로세로가 섞인다. 바로 세워 잰다
    await page.addStyleTag({ content: '.landing-sheet { transform: none }' })

    const marked = await box(page.locator('.landing-marked'))
    const highlight = await box(page.locator('.landing-highlight'))
    const overlap = Math.min(marked.x + marked.width, highlight.x + highlight.width) - Math.max(marked.x, highlight.x)
    expect(overlap / marked.width).toBeGreaterThanOrEqual(0.5)
    // 세로로도 그 글줄에 걸친다
    expect(highlight.y).toBeLessThan(marked.y + marked.height)
    expect(highlight.y + highlight.height).toBeGreaterThan(marked.y)

    const check = await box(page.locator('.landing-check'))
    const circle = await box(page.locator('.landing-circle'))
    const cx = check.x + check.width / 2
    const cy = check.y + check.height / 2
    expect(cx).toBeGreaterThan(circle.x)
    expect(cx).toBeLessThan(circle.x + circle.width)
    expect(cy).toBeGreaterThan(circle.y)
    expect(cy).toBeLessThan(circle.y + circle.height)

    const rules = page.locator('.landing-rule')
    const lines = page.locator('.landing-sheet-list text')
    const ruleGap = (await box(rules.nth(3))).y - (await box(rules.nth(2))).y
    const [first, last] = [await box(lines.first()), await box(lines.last())]
    expect(Math.abs((last.y - first.y) / 2 - ruleGap)).toBeLessThanOrEqual(1)
  })
}
