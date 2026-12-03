import { expect, test } from './fixtures'
import { nightlyFor } from './nightly'
import { Hands, openNote } from './helpers'

// #415-13 390 도구 막대는 옆으로 밀다 멈추면 단추가 반쯤 잘린 채 서지 않고 칸 경계에 선다.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

// #420-6 처음 연 자리에서 오른쪽 끝 칸이 반쯤 걸치지 않고, 탭만 할 때는 스냅(data-swipe)을 켜지 않는다.
for (const width of [360, 390]) {
  test(`${width} 도구 막대는 처음 연 자리에서 끝 칸이 걸치지 않고 탭으로는 스냅이 켜지지 않는다`, nightlyFor(width), async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await openNote(page)
    const bar = page.getByRole('navigation', { name: '도구' })
    await expect(bar).toHaveAttribute('data-more', 'end')
    // #434 오른쪽 끝의 「›」는 막대 안쪽 오른쪽 끝에 붙어 선다
    const more = bar.getByRole('button', { name: '도구 더 보기' })
    await expect(more).toBeVisible()
    // #434 이름을 감춘 막대에서 「설정 있음」 세모는 단추 아래 귀퉁이에 선다
    expect(await bar.locator('.tool-corner').first().evaluate((el) => getComputedStyle(el).bottom)).toBe('5px')
    const cut = await bar.evaluate((el) => {
      const b = el.getBoundingClientRect()
      const right = b.right - el.clientLeft - 1
      return [...el.children].filter((c) => {
        const r = c.getBoundingClientRect()
        return r.left < right - 1 && r.right > right + 1
      }).length
    })
    expect(cut).toBe(0)
    const hands = await Hands.on(page)
    const box = (await bar.boundingBox())!
    await hands.fingerTap({ x: box.x + 40, y: box.y + 25 })
    expect(await bar.getAttribute('data-swipe')).toBeNull()
    // #452-21 「›」를 누르면 막대가 밀린다. 앞의 탭이 연 도구 창은 먼저 닫는다
    await page.keyboard.press('Escape')
    await more.tap()
    await expect.poll(() => bar.evaluate((el) => el.scrollLeft), { timeout: 2_000 }).toBeGreaterThan(100)
  })
}

test('390 도구 막대를 중간까지 밀면 가장 가까운 단추 경계로 붙는다', { tag: '@nightly' }, async ({ page }, testInfo) => {
  await openNote(page)
  const bar = page.getByRole('navigation', { name: '도구' })
  const box = (await bar.boundingBox())!
  // 손가락으로 100px 민다. 실제 손가락처럼 걸음마다 렌더러가 받은 뒤 다음을 보낸다(한꺼번에 보내면 스냅 켜기가 스크롤 끝을 못 따라간다).
  // 첫 15px쯤은 끌기가 시작되는 거리라 막대는 85px쯤 움직이고, 칸 경계가 아닌 자리에 선다
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: box.y + 25, id: 1, force: 0.5 }] })
  await touch('touchStart', box.x + 300)
  for (let i = 1; i <= 12; i++) await touch('touchMove', box.x + 300 - (100 * i) / 12)
  await touch('touchEnd', 0)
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
