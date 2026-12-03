import { expect, test } from './fixtures'
import { cuttableSocket } from './cut'
import { createNote, freshKakaoId, Hands, kstHour, newBoxFocused, sealNow, todayPage } from './helpers'
import { connected, dialogOf, WIDTHS } from './leavehistory'
import { nightlyFor } from './nightly'

test.beforeEach(() => test.skip(kstHour() === 0, 'KST 0시대에는 지난 봉인 시각을 고를 수 없다'))

// #462 끊긴 채 새로 쓴 획·글 상자가, 그동안 장이 넘어간 뒤 다시 붙으면 새 장의 같은 자리로 옮겨진다(#268).
// 다시 붙는 연결이 맞추기 전에 4409로 거절되지 않아 서버가 끊긴 동안의 편집을 받는다. 바로 봉인(#373)으로 장을 넘긴다.
for (const { width, use } of WIDTHS) {
  test.describe(`${width}`, () => {
    test.use(use)

    test(`#462 ${width} 끊긴 채 새 획·새 글 상자 → 바로 봉인 → 복구: 새 장의 같은 자리에 있고 기록으로 갈 때 묻지 않는다`, nightlyFor(width), async ({ page }) => {
      const request = page.context().request
      const noteId = await createNote(request, { kakaoId: freshKakaoId() })
      const socket = await cuttableSocket(page)
      await page.goto(`/note/${noteId}`)
      await connected(page)

      await socket.cut()
      const v = (await page.locator('.page-viewport').boundingBox())!
      await (await Hands.on(page)).mouseStroke([
        { x: v.x + 60, y: v.y + 100 },
        { x: v.x + 200, y: v.y + 140 },
      ])
      await page.getByRole('button', { name: '글씨', exact: true }).click()
      await page.mouse.click(v.x + 60, v.y + 260)
      await newBoxFocused(page)
      await page.keyboard.insertText('끊긴 사이')
      const box = page.locator('.textbox', { hasText: '끊긴 사이' })
      // 종이(page-frame) 안의 자리(종이 폭에 대한 비율): 장이 바뀌어 화면 맞춤·배율이 달라져도 같은 자리면 같다
      const place = async () => {
        const [b, f] = [(await box.locator('.textbox-editor').boundingBox())!, (await page.locator('.page-frame').boundingBox())!]
        return { x: (b.x - f.x) / f.width, y: (b.y - f.y) / f.width }
      }
      const before = await place()

      // 끊긴 사이 장이 넘어간다(만든 사람이 새 페이지 시각을 지금으로: 앞 장은 아직 서버에 아무것도 없다)
      await sealNow(request, noteId)
      socket.restore()
      await page.evaluate(() => window.dispatchEvent(new Event('online')))

      // 새 장에 같은 글이 같은 자리에 있다
      await expect(page.locator('.toast')).toHaveText(/새 페이지/)
      await expect(box).toBeVisible()
      const after = await place()
      expect(Math.abs(after.x - before.x)).toBeLessThan(0.005)
      expect(Math.abs(after.y - before.y)).toBeLessThan(0.005)
      await connected(page)
      await expect.poll(async () => (await todayPage(request, noteId)).strokes.length, { timeout: 1_500, intervals: [20, 50, 100] }).toBe(1)
      const today = await todayPage(request, noteId)
      expect(today.boxes.map((b) => b.text)).toEqual(['끊긴 사이'])
      // 잃은 것이 없어 「지난 페이지에 들어가지 않은 것」 알림이 붙지 않는다
      await expect(page.locator('.toast')).not.toContainText('들어가지 않은 것')

      // 기록으로 갈 때 떠나기 창이 뜨지 않는다(모두 서버에 있다)
      await page.getByRole('link', { name: '기록' }).click()
      await expect(page).toHaveURL(new RegExp(`/note/${noteId}/history`))
      await expect(dialogOf(page)).toHaveCount(0)
    })
  })
}
