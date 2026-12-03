import { expect, test, type Page } from './fixtures'
import { addStroke } from '../src/page/doc'
import { createNote, Hands, nextFrames, openNote, penEraserStroke, savedStrokes, watchNote, zoomIn, type Pt } from './helpers'

// #95 범위·올가미 지우개, 펜 지우개 버튼

/** 펜으로 가로 획 하나를 긋고 그 자리(화면 좌표)를 돌려준다 */
async function oneLine(page: Page) {
  const saved = await openNote(page)
  const hands = await Hands.on(page)
  const vp = (await page.locator('.page-viewport').boundingBox())!
  await zoomIn(page)
  const y = vp.y + 250
  const path: Pt[] = Array.from({ length: 13 }, (_, i) => ({ x: vp.x + 150 + i * 20, y }))
  await hands.penStroke(path)
  await savedStrokes(page, saved, 1)
  return { saved, hands, vp, y, mid: vp.x + 270 }
}

const across = (x: number, y: number): Pt[] => Array.from({ length: 7 }, (_, i) => ({ x, y: y - 60 + i * 20 }))

test('#95 범위 지우개: 획 가운데를 지나가면 지나간 부분만 지워져 두 조각이 남는다', async ({ page }) => {
  const { saved, hands, y, mid } = await oneLine(page)
  await page.keyboard.press('e')
  await hands.penStroke(across(mid, y))
  const pieces = await savedStrokes(page, saved, 2)
  // 두 조각은 지우개 자리를 사이에 두고 왼쪽·오른쪽에 있다
  const xs = pieces.map((s) => s.points.filter((_, i) => i % 3 === 0))
  const [left, right] = xs.sort((a, b) => a[0] - b[0])
  expect(Math.max(...left)).toBeLessThan(Math.min(...right))
})

test('#95 올가미 지우개: 둘러싼 영역 안의 획을 지운다', async ({ page }) => {
  const { saved, hands, vp, y } = await oneLine(page)
  await page.keyboard.press('e')
  await page.getByRole('button', { name: /^지우개 크기/ }).click()
  await page.getByRole('radio', { name: /^올가미/ }).click()
  await page.keyboard.press('Escape')
  const loop: Pt[] = [
    { x: vp.x + 100, y: y - 80 },
    { x: vp.x + 500, y: y - 80 },
    { x: vp.x + 500, y: y + 80 },
    { x: vp.x + 100, y: y + 80 },
    { x: vp.x + 100, y: y - 70 },
  ]
  await hands.penStroke(loop)
  await savedStrokes(page, saved, 0)
})

test('#95 펜 지우개 버튼(button 5, buttons 32): 펜 도구 그대로 지우고, 떼면 다시 펜으로 그린다', async ({ page }) => {
  const { saved, hands, vp, y, mid } = await oneLine(page)
  await penEraserStroke(page, across(mid, y))
  await savedStrokes(page, saved, 2)
  await expect(page.getByRole('button', { name: /^펜/ }).first()).toHaveAttribute('aria-pressed', 'true')
  await nextFrames(page)
  await hands.penStroke([0, 1, 2, 3].map((i) => ({ x: vp.x + 150 + i * 20, y: vp.y + 450 })))
  await savedStrokes(page, saved, 3)
})

// tdraw S39: 모두 지우기는 지금 그리는 레이어의 남의 획까지 지우고, 되돌리면 다른 사람 화면에도 돌아온다.
// 레이어·거르기 규칙(한 사람)은 eraserModes.test.ts가 본다. 다른 사람(A)은 화면 없이 Node Yjs 연결로 둔다(#344).
test('#344 이 장 모두 지우기는 남의 획까지 지우고, 되돌리면 다른 사람 화면에도 돌아온다', async ({ page, request, baseURL }) => {
  const [noteId] = await Promise.all([createNote(request), page.context().request.get('/auth/dev-login?kakao_id=9002&next=/api/me')])
  const [seen] = await Promise.all([watchNote(request, noteId, baseURL!), page.goto(`/note/${noteId}`)])
  try {
    // A가 그은 획 하나
    addStroke(seen.doc, { id: 'a1', tool: 'pen', color: '#1F2328', width: 4, points: [300, 300, 0.5, 500, 340, 0.5], author: 'a', createdAt: Date.now() })
    const box = (await page.locator('.page-frame').boundingBox())!
    await (await Hands.on(page)).mouseStroke([{ x: box.x + 100, y: box.y + 200 }, { x: box.x + 200, y: box.y + 240 }])
    await expect.poll(() => seen.strokes(), { intervals: [20, 50, 100] }).toBe(2)
    // 확인 창은 화면 쪽 획 수를 센다: A의 획 a1이 화면 쪽 문서에 닿아 그려진 것(내 획과 둘)을 사건으로 기다린다(#456)
    await expect(page.locator('canvas[data-strokes]')).toHaveAttribute('data-strokes', '2')
    await page.getByRole('button', { name: /^지우개/ }).first().click()
    await page.locator('button[aria-haspopup="dialog"]').filter({ has: page.locator('.width-name') }).click()
    await page.getByRole('button', { name: '이 장 모두 지우기' }).click()
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toContainText('획 2개를 지워요')
    await confirm.getByRole('button', { name: '모두 지우기' }).click()
    await expect.poll(() => seen.strokes(), { intervals: [20, 50, 100] }).toBe(0)
    await page.locator('.toast').getByRole('button', { name: '되돌리기' }).click()
    await expect.poll(() => seen.strokes(), { intervals: [20, 50, 100] }).toBe(2)
  } finally {
    seen.close()
  }
})
