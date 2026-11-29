import { expect, type Locator, type Page } from '@playwright/test'
import { newBoxFocused, type openNote } from './helpers'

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
  // B 왼쪽 글: 폭 손잡이(보이는 12px)보다 바깥, 옛 넓힌 영역(36px) 안. 세로는 B 가운데(몸이 상자 아래로 비켜 설 수 있다, #360)
  const h = (await a.getByRole('separator', { name: '글 상자 폭 조절' }).boundingBox())!
  const onB = { x: h.x + h.width + 10, y: bb.y + bb.height / 2 }
  expect(onB.x).toBeGreaterThan(bb.x)
  return { a, b, onB, widthOf: async (l: Locator) => (await l.boundingBox())!.width }
}

/**
 * 오른쪽 상자 왼쪽 글을 누르고 치면 B에 들어가고, A를 다시 쓰는 중으로 두고(A의 손잡이가 살아 있다) 같은 자리를 끌어도 A의 폭은 그대로다.
 * at: 누를 자리 — B 글 왼쪽 끝에서 at px 안(보이는 폭 손잡이 몸이 덮던 자리, #349). 빼면 폭 손잡이 너머 10px(넓힌 영역이 덮던 자리, #342).
 */
export async function expectNeighborWins(page: Page, saved: Awaited<ReturnType<typeof openNote>>, press: Press, gap: number, at?: number) {
  const { a, b, onB, widthOf } = await adjacentBoxes(page, saved, press, gap)
  const aWidth = await widthOf(a)
  const p = at === undefined ? onB : { x: (await b.boundingBox())!.x + at, y: onB.y }
  await press.tap(p)
  await expect(b.locator('.textbox-editor')).toBeFocused()
  await page.keyboard.insertText('Q')
  await expect(b.locator('.textbox-editor')).toContainText('Q')
  await expect(a.locator('.textbox-editor')).toHaveText('one')
  const ab = (await a.boundingBox())!
  await press.tap({ x: ab.x + 8, y: onB.y })
  await expect(a.getByRole('separator', { name: '글 상자 폭 조절' })).toBeVisible()
  await press.drag(p, { x: p.x + 40, y: p.y })
  expect(await widthOf(a)).toBe(aWidth)
}

/**
 * #349 보기를 180° 돌리면 ⠿가 상자 오른쪽(화면 왼쪽)에 선다: 폭 손잡이 몸과 겹치지 않고, 몸 가운데를 끌면 폭이 바뀐다(상자가 옮겨지지 않는다).
 * rotate: 「시계 방향으로 돌리기」를 한 번 누른다.
 */
export async function expectRotatedHandleResizes(page: Page, saved: Awaited<ReturnType<typeof openNote>>, press: Press, rotate: () => Promise<void>) {
  await page.addStyleTag({ content: '.textbox-grip, .textbox-handle { transition: none !important }' })
  await rotate()
  await rotate()
  // 보이는 지면 칸의 오른쪽 2/3 자리: 돌린 보기에서 장 왼쪽 1/3쯤이라 장 오른쪽(화면 왼쪽)에 ⠿ 칸이 있다
  const at = await page.evaluate(() => {
    const f = document.querySelector('.page-frame')!.getBoundingClientRect()
    const v = document.querySelector('.page-viewport')!.getBoundingClientRect()
    const left = Math.max(f.left, v.left, 0)
    const right = Math.min(f.right, v.right, innerWidth)
    const top = Math.max(f.top, v.top, 0)
    const bottom = Math.min(f.bottom, v.bottom, innerHeight)
    return { x: left + (right - left) * 0.7, y: top + (bottom - top) / 3 }
  })
  await press.tap(at)
  const writing = page.locator('.textbox.is-focused .textbox-editor')
  await expect(writing).toBeFocused()
  await page.keyboard.insertText('one')
  await expect.poll(() => saved.boxes().length).toBe(1)
  const box = page.locator('.textbox.is-focused')
  const grip = box.getByRole('button', { name: /글 상자 옮기기/ })
  const handle = box.getByRole('separator', { name: '글 상자 폭 조절' })
  await expect(grip).toHaveAttribute('data-side', 'right')
  await expect(handle).toBeVisible()
  const g = (await grip.boundingBox())!
  const h = (await handle.boundingBox())!
  // 몸과 ⠿가 화면에서 겹치지 않는다
  expect(Math.min(g.x + g.width, h.x + h.width) - Math.max(g.x, h.x)).toBeLessThanOrEqual(0.5)
  const [before] = saved.boxes()
  const widthBefore = (await box.boundingBox())!.width
  const from = { x: h.x + h.width / 2, y: h.y + h.height / 2 }
  // 180° 돌린 보기: 화면 왼쪽으로 끌면 장 오른쪽으로 넓어진다
  await press.drag(from, { x: from.x - 40, y: from.y })
  await expect.poll(async () => (await box.boundingBox())!.width).toBeGreaterThan(widthBefore + 20)
  // 상자는 옮겨지지 않는다(⠿가 누름을 가져가지 않았다)
  expect(saved.boxes()[0]).toMatchObject({ x: before.x, y: before.y })
}

/**
 * #360 보기 180°에서 ⠿는 장 오른쪽(화면 왼쪽)을 먼저 고른다: 그 쪽에 상자 B가 맞붙어 있으면 ⠿·폭 손잡이가 B의 글 앞쪽을 덮었다.
 * B를 먼저 만들고, A를 B의 화면 오른쪽(장 왼쪽)에 gap(화면 px)만큼 띄워 만든 뒤, A를 쓰는 중으로 두고 B 글 앞쪽 at px를 누른다.
 * 돌린 보기에서 누른 점은 상자의 장 왼쪽 위, 곧 화면 오른쪽 아래다.
 */
export async function expectRotatedNeighborWins(page: Page, saved: Awaited<ReturnType<typeof openNote>>, press: Press, gap: number, at: number) {
  await page.addStyleTag({ content: '.textbox-grip, .textbox-handle { transition: none !important }' })
  const frame = (await page.locator('.page-frame').boundingBox())!
  const view = (await page.locator('.page-viewport').boundingBox())!
  const left = Math.max(frame.x, view.x)
  const right = Math.min(frame.x + frame.width, view.x + view.width)
  const y = Math.max(frame.y, view.y) + view.height / 2
  const writing = page.locator('.textbox.is-focused .textbox-editor')
  await press.tap({ x: left + (right - left) * 0.45, y })
  await expect(writing).toBeFocused()
  await page.keyboard.insertText('two')
  await expect.poll(() => saved.boxes().length).toBe(1)
  const bId = await page.locator('.textbox', { hasText: 'two' }).getAttribute('data-box-id')
  const b = page.locator(`.textbox[data-box-id="${bId}"]`)
  const bb = (await b.boundingBox())!
  await press.tap({ x: bb.x + 2 * bb.width + gap, y })
  await expect(page.locator('.textbox.is-focused')).not.toHaveAttribute('data-box-id', bId!)
  await expect(writing).toBeFocused()
  await page.keyboard.insertText('one')
  await expect.poll(() => saved.boxes().length).toBe(2)
  const a = page.locator('.textbox', { hasText: 'one' })
  const ab = (await a.boundingBox())!
  // 정말 맞붙었다(A가 B의 화면 오른쪽, 간격 0~8px, 세로로 겹친다)
  expect(ab.x - (bb.x + bb.width)).toBeGreaterThanOrEqual(-0.5)
  expect(ab.x - (bb.x + bb.width)).toBeLessThanOrEqual(8)
  expect(Math.min(ab.y + ab.height, bb.y + bb.height) - Math.max(ab.y, bb.y)).toBeGreaterThan(10)
  const grip = a.getByRole('button', { name: /글 상자 옮기기/ })
  await expect(grip).toBeVisible()
  // B 글 앞쪽(B의 장 왼쪽 = 화면 오른쪽 끝에서 at px 안)
  const p = { x: bb.x + bb.width - at, y: bb.y + bb.height / 2 }
  await press.tap(p)
  await expect(b.locator('.textbox-editor')).toBeFocused()
  await expect(page.locator('.format-bar')).toHaveCount(0)
  await page.keyboard.insertText('Q')
  await expect(b.locator('.textbox-editor')).toContainText('Q')
  await expect(a.locator('.textbox-editor')).toHaveText('one')
}

/**
 * #360 장 오른쪽 끝에 닿은 상자: 폭 손잡이가 장 밖으로 잘리지 않고(장 안에 12px 다 보인다) 끌면 폭이 바뀐다.
 * 장 오른쪽 끝에서 기본 폭(장 360px)보다 가까운 곳을 누르면 상자는 장 끝에 닿게 선다(clampBoxWidth). 최소 폭(장 120px)보다 넓게 만들어 줄일 수 있게 한다.
 */
export async function expectPageEdgeHandleResizes(page: Page, saved: Awaited<ReturnType<typeof openNote>>, press: Press) {
  await page.addStyleTag({ content: '.textbox-grip, .textbox-handle { transition: none !important }' })
  const frame = (await page.locator('.page-frame').boundingBox())!
  const view = (await page.locator('.page-viewport').boundingBox())!
  const right = Math.min(frame.x + frame.width, view.x + view.width)
  const scale = frame.width / 1600
  await press.tap({ x: right - 240 * scale, y: Math.max(frame.y, view.y) + view.height / 3 })
  const box = page.locator('.textbox.is-focused')
  await expect(box.locator('.textbox-editor')).toBeFocused()
  await page.keyboard.insertText('edge')
  await expect.poll(() => saved.boxes().length).toBe(1)
  const bx = (await box.boundingBox())!
  // 상자가 장 오른쪽 끝에 닿았다
  expect(frame.x + frame.width - (bx.x + bx.width)).toBeLessThanOrEqual(4)
  const handle = box.getByRole('separator', { name: '글 상자 폭 조절' })
  await expect(handle).toBeVisible()
  const h = (await handle.boundingBox())!
  // 손잡이는 장 안에 다 들어 있다(장 밖은 .page-frame이 잘라 누를 수 없다)
  expect(h.x + h.width).toBeLessThanOrEqual(frame.x + frame.width + 0.5)
  expect(h.width).toBeGreaterThanOrEqual(11.5)
  const before = saved.boxes()[0]
  const from = { x: h.x + h.width / 2, y: h.y + h.height / 2 }
  await press.drag(from, { x: from.x - 60, y: from.y })
  await expect.poll(async () => (await box.boundingBox())!.width).toBeLessThan(bx.width - 30)
  // 상자는 옮겨지지 않는다(⠿가 누름을 가져가지 않았다)
  expect(saved.boxes()[0]).toMatchObject({ x: before.x, y: before.y })
}

/**
 * #368 줄마다 둔 상자 셋(위·가운데·아래, 같은 왼쪽): 상자는 누른 줄 칸 위에서 서고 줄 간격(장 32px)보다 높아 위·아래 상자와 세로로 몇 px 겹친다.
 * 가운데 상자 오른쪽에 옆 상자가 맞붙으면 가운데 상자의 폭 손잡이 몸이 상자 오른쪽 가장자리 근처에 서고(왼쪽 바깥으로 가지 않는다), 끌면 폭이 바뀐다.
 * 옆 상자를 먼저, 그 왼쪽에 기본 폭(장 360px)만큼 떨어뜨려 위·가운데·아래 상자를 차례로 만든다(쓰는 상자 위에 서는 서식 막대를 누르지 않게 위에서부터).
 * stackedRow는 그 배치를 만들고 정말 그렇게 섰는지 본 뒤 가운데 상자를 쓰는 중으로 둔다(#376과 함께 쓴다).
 * shift: 위·아래 상자를 가운데 상자보다 이만큼(화면 px) 왼쪽에서 시작한다(#384).
 */
async function stackedRow(page: Page, saved: Awaited<ReturnType<typeof openNote>>, press: Press, shift = 0) {
  await page.addStyleTag({ content: '.textbox-grip, .textbox-handle { transition: none !important }' })
  const frame = (await page.locator('.page-frame').boundingBox())!
  const view = (await page.locator('.page-viewport').boundingBox())!
  const scale = frame.width / 1600
  const line = 32 * scale
  const top = Math.max(frame.y, view.y)
  const y = top + (Math.min(frame.y + frame.height, view.y + view.height) - top) / 2
  const focusedBox = page.locator('.textbox.is-focused')
  const make = async (p: Pt, text: string) => {
    const n = saved.boxes().length
    await press.tap(p)
    // 새 상자 편집기가 초점을 받기 전에 치면 글이 앞 상자(위 상자)에 들어간다(#375)
    await newBoxFocused(page)
    await page.keyboard.insertText(text)
    await expect.poll(() => saved.boxes().length).toBe(n + 1)
    const id = await focusedBox.getAttribute('data-box-id')
    return page.locator(`.textbox[data-box-id="${id}"]`)
  }
  const side = await make({ x: frame.x + frame.width * 0.6, y }, 'side')
  const sb = (await side.boundingBox())!
  const x = sb.x - sb.width
  // 쓰는 상자의 ⠿는 상자 왼쪽·아래 바깥에 서고 상자보다 높을 수 있다(50%에서 화면 36px, 상자 18px): 한 줄 아래 같은 왼쪽 누름이
  // 그 ⠿에 맞아 새 상자를 만들지 않는다(#375·#376). 줄 상자를 하나 만들 때마다 옆 상자를 눌러 쓰는 곳을 옮겨 손잡이를 거둔다
  // (옆 상자의 손잡이·서식 막대는 줄 상자 왼쪽 끝 쪽에 서지 않는다)
  const onSide = async () => {
    await press.tap({ x: sb.x + sb.width / 2, y: sb.y + sb.height / 2 })
    await expect(side.locator('.textbox-editor')).toBeFocused()
  }
  const up = await make({ x: x - shift, y: y - line }, 'up')
  await onSide()
  const a = await make({ x, y }, 'mid')
  await onSide()
  const down = await make({ x: x - shift, y: y + line }, 'down')
  const upb = (await up.boundingBox())!
  const dnb = (await down.boundingBox())!
  const ab = (await a.boundingBox())!
  // 정말 줄마다 섰다: 위·아래 상자가 가운데 상자보다 shift만큼 왼쪽에서 시작해 세로로 몇 px 겹치고, 옆 상자는 가운데 상자 오른쪽에 맞붙었다
  for (const [hi, lo] of [
    [upb, ab],
    [ab, dnb],
  ]) {
    expect(hi.y + hi.height - lo.y).toBeGreaterThan(0.5)
    expect(hi.y + hi.height - lo.y).toBeLessThan(12)
  }
  for (const o of [upb, dnb]) expect(Math.abs(ab.x - shift - o.x)).toBeLessThanOrEqual(0.5)
  expect(sb.x - (ab.x + ab.width)).toBeGreaterThanOrEqual(-0.5)
  expect(sb.x - (ab.x + ab.width)).toBeLessThanOrEqual(8)
  await press.tap({ x: ab.x + ab.width / 2, y: ab.y + ab.height / 2 })
  await expect(a.locator('.textbox-editor')).toBeFocused()
  return { scale, a, ab, down, upb, dnb, sb }
}

/** #368: 가운데 상자의 폭 손잡이 몸이 오른쪽 가장자리 근처에 서고 끌면 폭이 바뀐다 */
export async function expectStackedRowHandleResizes(page: Page, saved: Awaited<ReturnType<typeof openNote>>, press: Press) {
  const { scale, a, ab, sb } = await stackedRow(page, saved, press)
  const handle = a.getByRole('separator', { name: '글 상자 폭 조절' })
  await expect(handle).toBeVisible()
  const h = (await handle.boundingBox())!
  // 몸은 상자 오른쪽 가장자리 근처에 서고(자기 글 안쪽 끝 너머, 상자 왼쪽으로 가지 않는다) 옆 상자를 덮지 않는다
  expect(h.x).toBeGreaterThanOrEqual(ab.x + ab.width - h.width - 8 * scale - 0.5)
  expect(h.x + h.width).toBeLessThanOrEqual(sb.x + 0.5)
  const from = { x: h.x + h.width / 2, y: h.y + h.height / 2 }
  await press.drag(from, { x: from.x - 60, y: from.y })
  await expect.poll(async () => (await a.boundingBox())!.width).toBeLessThan(ab.width - 30)
  // 상자는 옮겨지지 않는다(⠿가 누름을 가져가지 않았다)
  const after = (await a.boundingBox())!
  expect(Math.abs(after.x - ab.x)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(after.y - ab.y)).toBeLessThanOrEqual(0.5)
}

/**
 * #376 같은 줄 상자 셋 + 옆 상자에서 가운데 상자의 ⠿: 같은 왼쪽에서 시작한 위·아래 상자는 ⠿의 왼쪽 자리를 막지 않는다.
 * 옆 상자 자리를 요소 offset(테두리 margin −2px만큼 모델보다 왼쪽·위)으로 재 모델 x와 견주던 탓에 왼쪽 자리가 막혀 ⠿가 상자 안에 섰고,
 * 50%에서는 ⠿(화면 36px)가 상자(18px)보다 높아 아래 상자 글 앞쪽을 덮어 그 누름을 가져갔다.
 * ⠿는 상자 왼쪽 바깥에 서고, 위·아래·옆 상자와 겹치지 않으며, 아래 상자 글 앞쪽을 누르면 그 상자에 쓴다.
 */
export async function expectStackedRowGripOutside(page: Page, saved: Awaited<ReturnType<typeof openNote>>, press: Press) {
  const { scale, a, ab, down, upb, dnb, sb } = await stackedRow(page, saved, press)
  const grip = a.getByRole('button', { name: /글 상자 옮기기/ })
  await expect(grip).toBeVisible()
  await expect(grip).toHaveAttribute('data-side', 'left')
  const g = (await grip.boundingBox())!
  // 상자 왼쪽 바깥: ⠿ 오른쪽 끝은 상자 테두리(2px) 안쪽 경계를 넘지 않는다
  expect(g.x + g.width).toBeLessThanOrEqual(ab.x + 2 * scale + 0.5)
  // 테두리(2px)는 견주지 않는다: 같은 왼쪽 상자들의 바깥 테두리는 모두 ⠿와 맞닿는다
  const inner = (r: { x: number; y: number; width: number; height: number }) => ({ x: r.x + 2, y: r.y + 2, width: r.width - 4, height: r.height - 4 })
  for (const o of [upb, dnb, sb].map(inner)) {
    const ox = Math.min(g.x + g.width, o.x + o.width) - Math.max(g.x, o.x)
    const oy = Math.min(g.y + g.height, o.y + o.height) - Math.max(g.y, o.y)
    expect(ox <= 0.5 || oy <= 0.5).toBe(true)
  }
  // 아래 상자 글 앞쪽(첫 글자)을 누르면 그 상자에 쓴다
  await press.tap({ x: dnb.x + 10, y: dnb.y + dnb.height / 2 })
  await expect(down.locator('.textbox-editor')).toBeFocused()
  await page.keyboard.insertText('Q')
  await expect(down.locator('.textbox-editor')).toContainText('Q')
  expect(saved.boxes()).toHaveLength(4)
}

/**
 * #384 50%·위·아래 줄 상자가 가운데 상자보다 40px 왼쪽에서 시작 + 옆 상자: ⠿ 바깥 자리(왼쪽·아래·위·오른쪽)가 다 막혀 상자 안에 선다.
 * ⠿는 화면에서 36px로 고정이라 상자(18px)보다 높아 상자 밖으로 넘쳐 아래 상자 글을 덮었다.
 * 상자 안의 ⠿는 위·아래·옆 상자와 겹치지 않고, 옛 ⠿가 덮던 아래 상자 글 자리를 누르면 그 상자에 쓴다.
 */
export async function expectStackedRowGripInside(page: Page, saved: Awaited<ReturnType<typeof openNote>>, press: Press) {
  const { a, ab, down, upb, dnb, sb } = await stackedRow(page, saved, press, 40)
  const grip = a.getByRole('button', { name: /글 상자 옮기기/ })
  await expect(grip).toBeVisible()
  await expect(grip).toHaveAttribute('data-side', 'inside')
  const g = (await grip.boundingBox())!
  // 테두리(2px)는 견주지 않는다: 맞붙은 상자들의 바깥 테두리는 ⠿와 맞닿을 수 있다
  const inner = (r: { x: number; y: number; width: number; height: number }) => ({ x: r.x + 2, y: r.y + 2, width: r.width - 4, height: r.height - 4 })
  for (const o of [upb, dnb, sb].map(inner)) {
    const ox = Math.min(g.x + g.width, o.x + o.width) - Math.max(g.x, o.x)
    const oy = Math.min(g.y + g.height, o.y + o.height) - Math.max(g.y, o.y)
    expect(ox <= 0.5 || oy <= 0.5).toBe(true)
  }
  // 옛 ⠿(가운데 상자 왼쪽 위에서 화면 24×36)가 덮던 아래 상자 글 자리를 누르면 그 상자에 쓴다
  await press.tap({ x: ab.x + 12, y: Math.max(dnb.y + dnb.height / 2, ab.y + ab.height + 1) })
  await expect(down.locator('.textbox-editor')).toBeFocused()
  await page.keyboard.insertText('Q')
  await expect(down.locator('.textbox-editor')).toContainText('Q')
  expect(saved.boxes()).toHaveLength(4)
}
