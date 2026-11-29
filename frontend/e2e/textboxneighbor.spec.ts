import { test } from '@playwright/test'
import { Hands, openNote } from './helpers'
import { expectNeighborWins } from './neighborBoxes'

// #342 터치: 고른 상자의 넓힌 폭 손잡이 영역이 오른쪽에 붙은 상자의 글을 가로채지 않는다.
for (const width of [390, 820]) {
  test.describe(`${width}`, () => {
    test.use({ viewport: { width, height: width === 820 ? 1180 : 844 } })
    for (const gap of [0, 6]) {
      test(`#342 ${width} 터치, 간격 ${gap}px: 붙은 오른쪽 상자의 왼쪽 글을 누르면 그 상자에 쓰고, 끌어도 왼쪽 상자 폭은 그대로다`, async ({ page }) => {
        const saved = await openNote(page)
        const hands = await Hands.on(page)
        await page.getByRole('button', { name: /^글씨/ }).first().tap()
        await expectNeighborWins(page, saved, { tap: (p) => hands.fingerTap(p), drag: (f, t) => hands.fingerDrag(f, t, 6) }, gap)
      })
    }
  })
}
