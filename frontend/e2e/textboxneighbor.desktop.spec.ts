import { test, type Page } from '@playwright/test'
import { openNote } from './helpers'
import { expectNeighborWins, expectRotatedHandleResizes, type Press } from './neighborBoxes'

// #342·#349 마우스: 고른 상자의 폭 손잡이(보이는 몸·넓힌 영역)가 오른쪽에 붙은 상자의 글을 가로채지 않는다.
test.use({ viewport: { width: 1280, height: 800 } })

const mouse = (page: Page): Press => ({
  tap: (p) => page.mouse.click(p.x, p.y),
  drag: async (f, t) => {
    await page.mouse.move(f.x, f.y)
    await page.mouse.down()
    await page.mouse.move(t.x, t.y, { steps: 6 })
    await page.mouse.up()
  },
})

for (const gap of [0, 6]) {
  test(`#342 1280 마우스, 간격 ${gap}px: 붙은 오른쪽 상자의 왼쪽 글을 누르면 그 상자에 쓰고, 끌어도 왼쪽 상자 폭은 그대로다`, async ({ page }) => {
    const saved = await openNote(page)
    await page.keyboard.press('t')
    await expectNeighborWins(page, saved, mouse(page), gap)
  })
}

// #349 보이는 폭 손잡이 몸이 붙은 상자 글 왼쪽 1~6px를 덮어 그 누름을 가져갔다
for (const gap of [0, 3]) {
  for (const at of [1, 4]) {
    test(`#349 1280 마우스, 간격 ${gap}px: 오른쪽 상자 글 왼쪽 ${at}px를 누르면 그 상자에 쓰고, 끌어도 왼쪽 상자 폭은 그대로다`, async ({ page }) => {
      const saved = await openNote(page)
      await page.keyboard.press('t')
      await expectNeighborWins(page, saved, mouse(page), gap, at)
    })
  }
}

test('#349 1280 마우스, 보기 180°: ⠿가 오른쪽에 서도 폭 손잡이 가운데를 끌면 폭이 바뀐다', async ({ page }) => {
  const saved = await openNote(page)
  await page.keyboard.press('t')
  await expectRotatedHandleResizes(page, saved, mouse(page), () => page.getByRole('button', { name: '시계 방향으로 돌리기', exact: true }).click())
})
