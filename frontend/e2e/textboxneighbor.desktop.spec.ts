import { test } from '@playwright/test'
import { openNote } from './helpers'
import { expectNeighborWins } from './neighborBoxes'

// #342 마우스: 고른 상자의 넓힌 폭 손잡이 영역이 오른쪽에 붙은 상자의 글을 가로채지 않는다.
test.use({ viewport: { width: 1280, height: 800 } })

for (const gap of [0, 6]) {
  test(`#342 1280 마우스, 간격 ${gap}px: 붙은 오른쪽 상자의 왼쪽 글을 누르면 그 상자에 쓰고, 끌어도 왼쪽 상자 폭은 그대로다`, async ({ page }) => {
    const saved = await openNote(page)
    await page.keyboard.press('t')
    await expectNeighborWins(
      page,
      saved,
      {
        tap: (p) => page.mouse.click(p.x, p.y),
        drag: async (f, t) => {
          await page.mouse.move(f.x, f.y)
          await page.mouse.down()
          await page.mouse.move(t.x, t.y, { steps: 6 })
          await page.mouse.up()
        },
      },
      gap,
    )
  })
}
