import { expect, test, type Page } from '@playwright/test'
import { openNote } from './helpers'
import { zoomPercent } from './helpers'
import {
  expectNeighborWins,
  expectPageEdgeHandleResizes,
  expectRotatedHandleResizes,
  expectRotatedNeighborWins,
  expectStackedRowGripInside,
  expectStackedRowGripOutside,
  expectStackedRowHandleResizes,
  type Press,
} from './neighborBoxes'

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
  await expectRotatedHandleResizes(page, saved, mouse(page), () => page.getByRole('button', { name: '화면 시계 방향으로 돌리기', exact: true }).click())
})

// #360 ⠿가 장 오른쪽(보기 180°에서 화면 왼쪽)에 서면 그 쪽에 맞붙은 상자의 글 앞쪽을 덮어 누름을 가져갔다
test('#360 1280 마우스, 보기 180°·100%, 간격 0: 맞붙은 옆 상자 글 앞쪽 4px를 누르면 그 상자에 쓴다', async ({ page }) => {
  const saved = await openNote(page)
  await page.keyboard.press('t')
  const rotate = page.getByRole('button', { name: '화면 시계 방향으로 돌리기', exact: true })
  await rotate.click()
  await rotate.click()
  const zoomIn = page.getByRole('button', { name: '확대', exact: true })
  for (let i = 0; i < 10 && (await zoomPercent(page)) < 100; i++) await zoomIn.click()
  await expect.poll(() => zoomPercent(page)).toBe(100)
  await expectRotatedNeighborWins(page, saved, mouse(page), 0, 4)
})

// #360 장 오른쪽 끝에 닿은 상자의 폭 손잡이가 장 밖으로 잘려 2~4px만 잡혔다
test('#360 1280 마우스: 장 오른쪽 끝에 닿은 상자의 폭 손잡이를 끌면 폭이 바뀐다', async ({ page }) => {
  const saved = await openNote(page)
  await page.keyboard.press('t')
  await expectPageEdgeHandleResizes(page, saved, mouse(page))
})

// #368 위·아래 상자가 이 상자 밑까지 뻗어 몸 줄에 걸치면 폭 손잡이가 그 상자 왼쪽 끝(이 상자 왼쪽 바깥)으로 당겨졌다
test('#368 1280 마우스: 줄 상자 셋(세로 4px 겹침) + 가운데 오른쪽 옆 상자에서 가운데 상자 폭 손잡이가 오른쪽에 서고 끌면 폭이 바뀐다', async ({ page }) => {
  const saved = await openNote(page)
  await page.keyboard.press('t')
  await expectStackedRowHandleResizes(page, saved, mouse(page))
})

// #376 50%: 같은 왼쪽 줄 상자의 offset을 모델 x와 견줘 ⠿ 왼쪽 자리가 막히고, ⠿가 상자 안에 서서 아래 상자 글 앞쪽을 덮었다
test('#376 1280 마우스, 50%: 줄 상자 셋 + 옆 상자에서 가운데 상자의 ⠿가 왼쪽 바깥에 서고 아래 상자 글 앞쪽을 누르면 그 상자에 쓴다', async ({ page }) => {
  const saved = await openNote(page)
  await page.keyboard.press('t')
  const zoomOut = page.getByRole('button', { name: '축소', exact: true })
  for (let i = 0; i < 10 && (await zoomPercent(page)) > 50; i++) await zoomOut.click()
  await expect.poll(() => zoomPercent(page)).toBe(50)
  await expectStackedRowGripOutside(page, saved, mouse(page))
})

// #384 50%: 바깥이 다 막혀 상자 안에 선 ⠿(화면 36px)가 상자(18px)보다 높아 아래 상자 글을 덮었다
test('#384 1280 마우스, 50%: 위·아래 줄 상자가 40px 왼쪽에서 시작하고 옆 상자가 붙으면 상자 안의 ⠿가 아래 상자 글을 덮지 않는다', async ({ page }) => {
  const saved = await openNote(page)
  await page.keyboard.press('t')
  const zoomOut = page.getByRole('button', { name: '축소', exact: true })
  for (let i = 0; i < 10 && (await zoomPercent(page)) > 50; i++) await zoomOut.click()
  await expect.poll(() => zoomPercent(page)).toBe(50)
  await expectStackedRowGripInside(page, saved, mouse(page))
})
