import { expect, test } from '@playwright/test'
import { Hands, openNote } from './helpers'

// #415-13 390 도구 막대는 옆으로 밀다 멈추면 단추가 반쯤 잘린 채 서지 않고 칸 경계에 선다.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

test('390 도구 막대를 중간까지 밀면 가장 가까운 단추 경계로 붙는다', async ({ page }, testInfo) => {
  await openNote(page)
  const bar = page.getByRole('navigation', { name: '도구' })
  const box = (await bar.boundingBox())!
  // 손가락으로 100px 민다(첫 15px쯤은 끌기가 시작되는 거리라 막대는 85px쯤 움직이고, 칸 경계가 아닌 자리에 선다)
  await (await Hands.on(page)).fingerDrag({ x: box.x + 300, y: box.y + 25 }, { x: box.x + 200, y: box.y + 25 }, 8)
  await expect.poll(() => bar.evaluate((el) => el.scrollLeft), { timeout: 2_000 }).toBeGreaterThan(10)
  // 어느 한 칸의 왼쪽 끝이 막대 왼쪽 안쪽에 설 때까지(스냅이 끝날 때까지) 본다
  await expect
    .poll(
      () =>
        bar.evaluate((el) => {
          const left = el.getBoundingClientRect().left + el.clientLeft + 4
          return Math.min(...[...el.children].map((c) => Math.abs(c.getBoundingClientRect().left - left)))
        }),
      { timeout: 2_000 },
    )
    .toBeLessThan(2)
  await page.screenshot({ path: testInfo.outputPath('toolbar-snap-390.png'), clip: { x: 0, y: 90, width: 390, height: 120 } })
})
