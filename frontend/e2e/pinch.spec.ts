import { expect, test } from './fixtures'
import { Hands, nextFrames, openNote, scrollTopOf, serverDoc, zoomIn, zoomPercent } from './helpers'

// #34 핀치 확대·두 손가락 스크롤

test('#34 두 손가락 벌리기로 배율이 커지고 손을 떼면 그 값에 머문다', async ({ page }) => {
  await openNote(page)
  const hands = await Hands.on(page)
  const vp = (await page.locator('.page-viewport').boundingBox())!
  const before = await zoomPercent(page)
  await hands.pinch({ x: vp.x + vp.width / 2, y: vp.y + vp.height / 2 }, 100, 300, 10)
  await expect.poll(() => zoomPercent(page)).toBeGreaterThan(before)
  // 손을 뗀 뒤에도 그 배율에 머문다(맞춤으로 돌아가지 않는다)
  const after = await zoomPercent(page)
  await nextFrames(page)
  expect(await zoomPercent(page)).toBe(after)
  await expect(page.getByRole('button', { name: '폭에 맞추기' })).toHaveAttribute('aria-pressed', 'false')
})

test('#34 두 손가락 나란히 끌기는 확대 없이 종이를 스크롤한다', async ({ page }) => {
  const saved = await openNote(page)
  const hands = await Hands.on(page)
  const vp = (await page.locator('.page-viewport').boundingBox())!
  await zoomIn(page)
  const zoom = await zoomPercent(page)
  const top = await scrollTopOf(page)
  await hands.twoFingerDrag({ x: vp.x + vp.width / 2, y: vp.y + 700 }, { x: 0, y: -300 })
  await expect.poll(() => scrollTopOf(page)).toBeGreaterThan(top + 100)
  expect(await zoomPercent(page)).toBe(zoom)
  expect(saved.strokes()).toHaveLength(0)
})

for (const how of ['together', 'after-first'] as const) {
  test(`#365 글씨 도구로 두 손가락 확대(${how === 'together' ? '함께' : '첫 손가락 뒤'})는 글 상자를 남기지 않는다`, async ({ page }) => {
    const saved = await openNote(page)
    const hands = await Hands.on(page)
    await page.getByRole('button', { name: /^글씨/ }).first().tap()
    const vp = (await page.locator('.page-viewport').boundingBox())!
    const before = await zoomPercent(page)
    const c = { x: vp.x + vp.width / 2, y: vp.y + vp.height / 2 }
    // 걸음마다 렌더러의 다음 프레임을 기다리는 왕복이라 걸음 수만큼 시간이 든다: 배율이 오르는 것을 보는 데는 5걸음이면 된다(#437)
    if (how === 'together') await hands.pinch(c, 100, 300, 5)
    else await hands.pinchAfterFirst(c, 100, 300, 5)
    await expect.poll(() => zoomPercent(page)).toBeGreaterThan(before)
    await nextFrames(page)
    await expect(page.locator('.textbox')).toHaveCount(0)
    expect(saved.boxes()).toHaveLength(0)
    // 다시 열어도 서버에 남은 상자가 없다
    const server = serverDoc(page)
    await page.reload()
    await expect.poll(server.synced).toBe(true)
    expect(server.boxes()).toBe(0)
    await expect(page.locator('.textbox')).toHaveCount(0)
  })
}
