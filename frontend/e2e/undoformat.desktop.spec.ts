import { expect, test } from './fixtures'
import { newBoxFocused, openNote } from './helpers'
import { WIDTHS } from './leavehistory'
import { nightlyFor } from './nightly'

// #465 글자 크기·굵게를 바꾼 글 상자를 지웠다가 되돌리면 그 서식 그대로다(색은 vitest 표 src/page/undoFormat.test.ts). 지우기는 키, 되돌리기는 도구 막대 단추.
// SHOTS_DIR 를 주면 지우기 전·되돌린 뒤 화면 사진을 그 폴더에 남긴다.
for (const { width, use } of WIDTHS) {
  test.describe(`${width}`, () => {
    test.use(use)
    test(`#465 ${width} 크기·굵게를 바꾼 글 상자를 지웠다 되돌려도 서식이 남는다`, nightlyFor(width), async ({ page }) => {
      await openNote(page)
      const vp = (await page.locator('.page-viewport').boundingBox())!
      await page.getByRole('button', { name: '글씨', exact: true }).click()
      await page.mouse.click(vp.x + 40, vp.y + 120)
      await newBoxFocused(page)
      await page.keyboard.insertText('크게 굵게')
      await page.getByRole('button', { name: /글 상자 옮기기/ }).click()
      const bar = page.getByRole('toolbar', { name: '글자 서식' })
      await bar.waitFor()
      for (let i = 0; i < 3; i++) await bar.getByRole('button', { name: '글자 크기 2px 크게' }).click()
      await bar.getByRole('button', { name: '굵게' }).click()
      const shape = () => page.locator('.textbox-editor').evaluate((e) => e.innerHTML)
      const formatted = await shape()
      expect(formatted).toMatch(/font-size: \d+px;"><strong>크게 굵게<\/strong>/)
      const shot = async (name: string) => {
        if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${width}-${name}.png` })
      }
      await shot('1-before')

      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: '선택·이동' }).click()
      const at = (await page.locator('.textbox').boundingBox())!
      await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
      await page.keyboard.press('Delete')
      await expect(page.locator('.textbox')).toHaveCount(0)
      await shot('2-deleted')
      await page.getByRole('button', { name: /^되돌리기/ }).first().click()
      await expect(page.locator('.textbox')).toHaveCount(1)
      expect(await shape()).toBe(formatted)
      await shot('3-undone')
    })
  })
}
