import { expect, type Locator, type Page } from '@playwright/test'
import type { openNote } from './helpers'

type Pt = { x: number; y: number }
/** 누르기·끌기: 손가락(Hands) 또는 마우스 */
export type Press = { tap: (p: Pt) => Promise<void>; drag: (from: Pt, to: Pt) => Promise<void> }

/**
 * #342 맞붙은 두 상자: 왼쪽 상자 A(쓰는 중이라 폭 손잡이가 살아 있다)의 오른쪽 가장자리에 상자 B를 gap(화면 px)만큼 띄워 붙인다.
 * B를 먼저 만들고, A를 B 왼쪽에 기본 폭(장 360px)만큼 떨어진 곳에 만든다.
 */
export async function adjacentBoxes(page: Page, saved: Awaited<ReturnType<typeof openNote>>, press: Press, gap: number) {
  await page.addStyleTag({ content: '.textbox-grip, .textbox-handle { transition: none !important }' })
  const frame = (await page.locator('.page-frame').boundingBox())!
  const y = frame.y + frame.height / 3
  const writing = page.getByRole('textbox', { name: '글 상자' })
  await press.tap({ x: frame.x + frame.width * 0.6, y })
  await expect(writing).toBeFocused()
  await page.keyboard.insertText('two')
  await expect.poll(() => saved.boxes().length).toBe(1)
  // 글이 바뀌어도 같은 상자를 가리키게 id로 잡는다
  const bId = await page.locator('.textbox', { hasText: 'two' }).getAttribute('data-box-id')
  const b = page.locator(`.textbox[data-box-id="${bId}"]`)
  // 새 상자는 누른 자리에서 기본 폭(장 360px)으로 선다: B의 화면 폭이 그만큼이다
  const bBox = (await b.boundingBox())!
  await press.tap({ x: bBox.x - bBox.width - gap, y })
  await expect(page.locator('.textbox.is-focused')).not.toHaveAttribute('data-box-id', bId!)
  await expect(page.locator('.textbox.is-focused .textbox-editor')).toBeFocused()
  await page.keyboard.insertText('one')
  await expect.poll(() => saved.boxes().length).toBe(2)
  const aId = await page.locator('.textbox', { hasText: 'one' }).getAttribute('data-box-id')
  const a = page.locator(`.textbox[data-box-id="${aId}"]`)
  const ab = (await a.boundingBox())!
  const bb = (await b.boundingBox())!
  // 정말 맞붙었다(간격 0~8px, 세로로 겹친다)
  expect(bb.x - (ab.x + ab.width)).toBeGreaterThanOrEqual(-0.5)
  expect(bb.x - (ab.x + ab.width)).toBeLessThanOrEqual(8)
  await expect(a.getByRole('separator', { name: '글 상자 폭 조절' })).toBeVisible()
  // B 왼쪽 글: 폭 손잡이(보이는 12px)보다 바깥, 옛 넓힌 영역(36px) 안
  const h = (await a.getByRole('separator', { name: '글 상자 폭 조절' }).boundingBox())!
  const onB = { x: h.x + h.width + 10, y: h.y + h.height / 2 }
  expect(onB.x).toBeGreaterThan(bb.x)
  return { a, b, onB, widthOf: async (l: Locator) => (await l.boundingBox())!.width }
}

/** 오른쪽 상자 왼쪽 글을 누르고 치면 B에 들어가고, 끌어도 A의 폭은 그대로다 */
export async function expectNeighborWins(page: Page, saved: Awaited<ReturnType<typeof openNote>>, press: Press, gap: number) {
  const { a, b, onB, widthOf } = await adjacentBoxes(page, saved, press, gap)
  const aWidth = await widthOf(a)
  await press.tap(onB)
  await expect(b.locator('.textbox-editor')).toBeFocused()
  await page.keyboard.insertText('Q')
  await expect(b.locator('.textbox-editor')).toContainText('Q')
  await expect(a.locator('.textbox-editor')).toHaveText('one')
  await press.drag(onB, { x: onB.x + 40, y: onB.y })
  expect(await widthOf(a)).toBe(aWidth)
}
