import { expect, test, type Locator } from './fixtures'
import { Hands, newBoxFocused, openNote } from './helpers'
import { nightlyFor } from './nightly'

// #465 리뷰어가 밟은 길: 글 상자를 편집하지 않고 상자로 고른 채 서식 막대 「글자 크기 크게」 → 「고른 것 지우기」 → 되돌리기.
// 지운 모습(크기 마크) 그대로 돌아오고, 한 번 더 되돌리면 크기 바꾸기 전이다(상자 단위 서식도 따로 되돌릴 단계).
// 390 은 고치는 동안 글을 읽게 확대(useReadableEditing, 0.23→0.5배)하므로 상자 테두리는 서식 중에만 2.2배다. 테두리는 글자 크기 마크로 바뀌지 않는다(폭 고정·줄 32px).
// SHOTS_DIR 를 주면 서식 건 뒤·되돌린 뒤 화면 사진을 그 폴더에 남긴다.
const SIZES = [
  { width: 390, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { width: 1280, use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false } },
] as const

for (const { width, use } of SIZES) {
  test.describe(`${width}`, () => {
    test.use(use)
    test(`#465 ${width} 상자로 고른 채 크기를 바꾼 글 상자를 지웠다 되돌리면 바꾼 크기, 한 번 더면 처음 크기`, nightlyFor(width), async ({ page }) => {
      await openNote(page)
      const touch = width === 390
      const hands = await Hands.on(page)
      const tap = (x: number, y: number) => (touch ? hands.fingerTap({ x, y }) : page.mouse.click(x, y))
      const press = (l: Locator) => (touch ? l.tap() : l.click())
      const vp = (await page.locator('.page-viewport').boundingBox())!
      await page.getByRole('button', { name: '글씨', exact: true }).click()
      await tap(vp.x + 40, vp.y + 120)
      await newBoxFocused(page)
      await page.keyboard.insertText('크기')
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: '선택·이동' }).click()
      const box = page.locator('.textbox')
      const at = (await box.boundingBox())!
      await tap(at.x + at.width / 2, at.y + at.height / 2)
      await expect(page.getByRole('button', { name: '고른 것 지우기' })).toBeVisible()

      await press(page.getByRole('button', { name: /글 상자 옮기기/ }))
      await press(page.getByRole('toolbar', { name: '글자 서식' }).getByRole('button', { name: '글자 크기 크게' }))
      const editor = page.locator('.textbox-editor')
      const sized = editor.locator('span[style*="font-size"]')
      await expect(sized).toHaveCount(1)
      const shape = () => editor.evaluate((e) => e.innerHTML)
      const formatted = await shape()
      const shot = async (name: string) => {
        if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/box-${width}-${name}.png` })
      }
      await shot('1-formatted')

      await press(page.getByRole('button', { name: '고른 것 지우기' }))
      await expect(box).toHaveCount(0)
      const undo = page.getByRole('button', { name: /^되돌리기/ }).first()
      await press(undo)
      await expect(box).toHaveCount(1)
      expect(await shape()).toBe(formatted)
      // 확대가 풀린 테두리는 처음 고를 때와 같다(크기 마크와 무관)
      const back = (await box.boundingBox())!
      expect(Math.abs(back.width - at.width)).toBeLessThan(1)
      expect(Math.abs(back.height - at.height)).toBeLessThan(1)
      await shot('2-undone')

      await expect(undo).toBeEnabled()
      await press(undo)
      await expect(box).toHaveCount(1)
      await expect(sized).toHaveCount(0)
      await shot('3-undone-again')
    })
  })
}
