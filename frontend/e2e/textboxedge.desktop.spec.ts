import { expect, test } from '@playwright/test'
import { openNote, zoomPercent } from './helpers'

// #377 마우스: 글 상자 테두리 안쪽 1~2px(장 px, 편집기 밖)를 누르고 치면 친 글이 그 상자에 들어간다(초점이 body로 가 사라지지 않는다).
// 보기 0·90·180·270°, 아무것도 쓰지 않을 때와 다른 상자를 쓰는 중일 때.
test.use({ viewport: { width: 1280, height: 800 } })

for (const rotation of [0, 90, 180, 270]) {
  for (const [at, writingP] of [[1, false], [2, true]] as const) {
    test(`#377 1280 마우스, 보기 ${rotation}°·100%, ${writingP ? 'P를 쓰는 중' : '쓰지 않을 때'}: Q 테두리 +${at}px를 누르고 친 Z가 Q에 들어간다`, async ({ page }) => {
      const saved = await openNote(page)
      await page.keyboard.press('t')
      const rotate = page.getByRole('button', { name: '화면 시계 방향으로 돌리기', exact: true })
      for (let i = 0; i < rotation / 90; i++) await rotate.click()
      const zoomIn = page.getByRole('button', { name: '확대', exact: true })
      for (let i = 0; i < 10 && (await zoomPercent(page)) < 100; i++) await zoomIn.click()
      await expect.poll(() => zoomPercent(page)).toBe(100)

      // 화면에 비스듬히 상자 둘(P·Q): 돌린 보기에서 세로로 선 상자도 겹치지 않는다
      const vp = page.viewportSize()!
      const writing = page.locator('.textbox.is-focused .textbox-editor')
      await page.mouse.click(vp.width * 0.35, vp.height * 0.35)
      await expect(writing).toBeFocused()
      await page.keyboard.insertText('p')
      await page.mouse.click(vp.width * 0.65, vp.height * 0.65)
      await expect(writing).toHaveText('')
      await expect(writing).toBeFocused()
      await page.keyboard.insertText('q')
      await expect.poll(() => saved.boxes().length).toBe(2)
      const p = page.locator('.textbox', { hasText: 'p' })
      const q = page.locator('.textbox', { hasText: 'q' })

      if (writingP) {
        await p.locator('.textbox-editor').click()
        await expect(p.locator('.textbox-editor')).toBeFocused()
      } else {
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
        await expect(q.locator('.textbox-editor')).not.toBeFocused()
      }

      // Q의 화면 네 변 가운데 중 1px 안쪽이 상자 테두리(편집기·⠿·폭 손잡이 밖)인 변에서 at px 안쪽
      const press = await q.evaluate((el, d) => {
        const r = el.getBoundingClientRect()
        const sides = [
          [{ x: r.left + 1, y: r.top + r.height / 2 }, { x: r.left + d, y: r.top + r.height / 2 }],
          [{ x: r.left + r.width / 2, y: r.bottom - 1 }, { x: r.left + r.width / 2, y: r.bottom - d }],
          [{ x: r.left + r.width / 2, y: r.top + 1 }, { x: r.left + r.width / 2, y: r.top + d }],
        ]
        return sides.find(([edge]) => document.elementFromPoint(edge.x, edge.y) === el)?.[1] ?? null
      }, at)
      expect(press).not.toBeNull()
      await page.mouse.click(press!.x, press!.y)
      await expect(q.locator('.textbox-editor')).toBeFocused()
      await page.keyboard.insertText('Z')
      await expect(q.locator('.textbox-editor')).toHaveText(/^(Zq|qZ)$/)
      await expect(p.locator('.textbox-editor')).toHaveText('p')
      await expect.poll(() => saved.boxes().length).toBe(2)
    })
  }
}
