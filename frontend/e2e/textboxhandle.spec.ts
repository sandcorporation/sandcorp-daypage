import { expect, test, type Page } from './fixtures'
import { Hands, newBoxFocused, openNote } from './helpers'

// #383 펜·손가락: 폭 손잡이의 넓힌 누르는 영역(#337)으로 끄는 길은 그대로, 끌지 않고 뗀 톡이 보이는 손잡이 밖이면 그 자리에 새 상자가 생긴다.
for (const width of [820, 390]) {
  test.describe(`${width}`, () => {
    test.use({ viewport: { width, height: width === 820 ? 1180 : 844 } })
    for (const input of ['finger', 'pen'] as const) {
      test(`#383 ${width} ${input === 'pen' ? '펜' : '손가락'}: 넓힌 영역을 끌면 폭이 바뀌고, 톡 누르면 그 자리에 새 상자가 생긴다`, { tag: '@nightly' }, async ({ page }) => {
        const saved = await openNote(page)
        await page.addStyleTag({ content: '.textbox-grip, .textbox-handle { transition: none !important }' })
        const hands = await Hands.on(page)
        const tap = (p: { x: number; y: number }) => (input === 'pen' ? hands.penStroke([p]) : hands.fingerTap(p))
        const drag = (from: { x: number; y: number }, dx: number) =>
          input === 'pen'
            ? hands.penStroke([0, 1, 2, 3, 4, 5, 6].map((i) => ({ x: from.x + (dx * i) / 6, y: from.y })))
            : hands.fingerDrag(from, { x: from.x + dx, y: from.y }, 6)
        const frame = (await page.locator('.page-frame').boundingBox())!
        await page.getByRole('button', { name: /^글씨/ }).first().tap()
        await tap({ x: frame.x + frame.width * 0.15, y: frame.y + frame.height / 4 })
        await newBoxFocused(page)
        await page.keyboard.insertText('재고1')
        await expect.poll(() => saved.boxes().length).toBe(1)
        const first = page.locator('.textbox', { hasText: '재고1' })
        const handle = first.getByRole('separator', { name: '글 상자 폭 조절' })
        await expect(handle).toBeVisible()
        const widthOf = async () => (await first.boundingBox())!.width

        // 보이는 손잡이 바깥(넓힌 영역)을 잡아 끌면 폭이 바뀐다(#337 그대로)
        const before = await widthOf()
        const h = (await handle.boundingBox())!
        await drag({ x: h.x + h.width + 12, y: h.y + h.height / 2 }, -40)
        await expect.poll(widthOf).toBeLessThan(before - 20)

        // 같은 자리를 끌지 않고 톡 누르면 새 상자가 생기고 친 글은 그 상자에 들어간다
        const h2 = (await handle.boundingBox())!
        const outer = { x: h2.x + h2.width + 12, y: h2.y + h2.height / 2 }
        expect(await hitAt(page, outer)).toBe('textbox-handle')
        await tap(outer)
        await newBoxFocused(page)
        await page.keyboard.insertText('문의1')
        await expect.poll(() => saved.boxes().length).toBe(2)
        await expect(first.locator('.textbox-editor')).toHaveText('재고1')
        await expect(page.locator('.textbox', { hasText: '문의1' }).locator('.textbox-editor')).toHaveText('문의1')
      })
    }
  })
}

const hitAt = (page: Page, p: { x: number; y: number }) => page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.className ?? '', p)
