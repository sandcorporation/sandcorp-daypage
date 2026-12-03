import { expect, type Locator, test } from './fixtures'
import { nightlyFor } from './nightly'

// #423 랜딩 견본 종이는 어느 폭에서나 종이 줄·글·형광펜·동그라미가 한 좌표계로 맞는다. 한 폭만 보면 회귀를 놓친다.
const box = async (l: Locator) => (await l.boundingBox())!

for (const width of [360, 390, 768, 1280]) {
  test(`#423 ${width} 견본 종이: 형광펜은 「(우유, 계란)」 위, 체크는 동그라미 안, 줄 간격은 글줄 높이`, nightlyFor(width), async ({ page }) => {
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

    // 동그라미는 고르지 않은 곡선이라 감싸는 상자의 귀퉁이는 원 밖이다. 체크 중심이 곡선 안인지를 svg 좌표로 본다(#429)
    const inCircle = await page.locator('.landing-check').evaluate((check: SVGPathElement) => {
      const { x, y, width, height } = check.getBBox()
      const circle = check.ownerSVGElement!.querySelector<SVGPathElement>('.landing-circle')!
      return circle.isPointInFill(new DOMPoint(x + width / 2, y + height / 2))
    })
    expect(inCircle).toBe(true)

    const rules = page.locator('.landing-rule')
    const ruleGap = (await box(rules.nth(3))).y - (await box(rules.nth(2))).y
    const middles = await page.locator('.landing-sheet-list text').evaluateAll((texts) =>
      texts.map((t) => t.getBoundingClientRect()).map((r) => r.y + r.height / 2),
    )
    // 높이가 가까운 글끼리 한 줄로 묶는다
    const lines: number[][] = []
    for (const y of middles.sort((a, b) => a - b)) {
      const line = lines.at(-1)
      if (line && y - line[0] < ruleGap / 2) line.push(y)
      else lines.push([y])
    }
    expect(lines.map((l) => l.length)).toEqual([1, 2, 1])
    // 같은 줄의 글은 기준선이 같고, 모든 인접 줄은 종이 줄 간격이다
    for (const line of lines) expect(line.at(-1)! - line[0]).toBeLessThanOrEqual(1)
    for (let i = 1; i < lines.length; i++) expect(Math.abs(lines[i][0] - lines[i - 1][0] - ruleGap)).toBeLessThanOrEqual(1)
  })
}
