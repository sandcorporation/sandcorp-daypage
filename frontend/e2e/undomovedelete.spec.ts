import { expect, test, type Locator } from './fixtures'
import { Hands, newBoxFocused, openNote } from './helpers'
import { nightlyFor } from './nightly'

// #467 글 상자 손잡이를 끌어 옮기고 바로(고정 대기 없이) 「고른 것 지우기」를 눌러도 이동과 삭제는 따로 되돌릴 단계다.
// 되돌리기 한 번에 지우기 직전 자리(B)·본문, 두 번째에 이동 전 자리(A). 1280 은 PR 검사, 390 은 밤 검사(#437).
// SHOTS_DIR 를 주면 옮긴 뒤·되돌린 뒤 화면 사진을 그 폴더에 남긴다.
const SIZES = [
  { width: 390, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { width: 1280, use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false } },
] as const

for (const { width, use } of SIZES) {
  test.describe(`${width}`, () => {
    test.use(use)
    test(`#467 ${width} 옮기고 바로 고른 것 지우기: 되돌리기 한 번에 옮긴 자리, 두 번째에 처음 자리`, nightlyFor(width), async ({ page }) => {
      await openNote(page)
      const touch = width === 390
      const hands = await Hands.on(page)
      const tap = (x: number, y: number) => (touch ? hands.fingerTap({ x, y }) : page.mouse.click(x, y))
      const press = (l: Locator) => (touch ? l.tap() : l.click())
      const vp = (await page.locator('.page-viewport').boundingBox())!
      await page.getByRole('button', { name: '글씨', exact: true }).click()
      await tap(vp.x + 40, vp.y + 120)
      await newBoxFocused(page)
      await page.keyboard.insertText('옮김')
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: '선택·이동' }).click()
      const box = page.locator('.textbox')
      const a = (await box.boundingBox())!
      await tap(a.x + a.width / 2, a.y + a.height / 2)
      const del = page.getByRole('button', { name: '고른 것 지우기' })
      await expect(del).toBeVisible()
      const shot = async (name: string) => {
        if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/move-${width}-${name}.png` })
      }
      await shot('1-before')

      // 손잡이를 끌어 옮긴다
      const grip = (await page.getByRole('button', { name: /글 상자 옮기기/ }).boundingBox())!
      const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 }
      const to = { x: from.x + 90, y: from.y + 140 }
      if (touch) await hands.fingerDrag(from, to)
      else {
        await page.mouse.move(from.x, from.y)
        await page.mouse.down()
        await page.mouse.move(to.x, to.y, { steps: 6 })
        await page.mouse.up()
      }
      await expect.poll(async () => (await box.boundingBox())!.y).toBeGreaterThan(a.y + 40)
      const b = (await box.boundingBox())!
      await shot('2-moved')

      // 옮기자마자 지운다
      await press(del)
      await expect(box).toHaveCount(0)
      const undo = page.getByRole('button', { name: /^되돌리기/ }).first()

      await press(undo)
      await expect(box).toHaveCount(1)
      await expect(box).toContainText('옮김')
      const back = (await box.boundingBox())!
      expect(Math.abs(back.x - b.x)).toBeLessThan(2)
      expect(Math.abs(back.y - b.y)).toBeLessThan(2)
      await shot('3-undone')

      await press(undo)
      await expect(box).toHaveCount(1)
      await expect.poll(async () => Math.abs((await box.boundingBox())!.y - a.y)).toBeLessThan(2)
      expect(Math.abs((await box.boundingBox())!.x - a.x)).toBeLessThan(2)
      await shot('4-undone-again')
    })
  })
}
