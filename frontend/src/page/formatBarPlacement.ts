import { dockAt } from './toolbarDock'
import { pageToDisplay, viewMatrix, VIEW_IDENTITY, type ViewTransform } from './viewTransform'

/** 서식 막대와 가림 사이 여유(px) */
const BAR_GAP = 8
/** 막대를 상자 위에 띄울 때 상자 윗변과의 틈(화면 px) */
const ABOVE_GAP = 6

type Span = { left: number; right: number }
export type Rect = { left: number; top: number; right: number; bottom: number }

/** 한 축의 범위(화면 px) 밖으로 나간 요소를 안으로 밀 거리. 범위보다 길면 시작(왼쪽·위) 끝을 맞춘다. */
export function shiftIntoBounds(rect: Span, bounds: Span): number {
  if (rect.right > bounds.right) return Math.max(bounds.right - rect.right, bounds.left - rect.left)
  return rect.left < bounds.left ? bounds.left - rect.left : 0
}

/** 화면 위·아래 가장자리에 떠 있는 것. 막대와 가로로 겹치면 보이는 칸의 그 끝을 깎는다. */
export type Covers = { top: Rect[]; bottom: Rect[] }

/**
 * 떠 있는 것(머리글·도구 막대·바닥 칩·보기 칸·곡선 막대)을 화면에 실제로 놓인 자리로 위·아래·옆 가림으로 가른다(#319).
 * 붙임 저장값이 아니라 사각형으로 고른다: 좁은·낮은 화면은 붙임을 무시해 「아래」로 저장된 막대도 위에 놓인다.
 * 사각형 가운데가 가장 가까운 화면 가장자리(폭·높이에 대한 상대 거리, dockAt)로 정한다. 옆 가림은 지면 칸이 이미 비켜서므로 세로 칸을 깎지 않는다.
 */
export function sortCovers(view: { width: number; height: number }, floating: Rect[]): Covers & { side: Rect[] } {
  const out: Covers & { side: Rect[] } = { top: [], bottom: [], side: [] }
  if (view.width <= 0 || view.height <= 0) return out
  for (const r of floating) {
    if (r.right <= r.left || r.bottom <= r.top) continue
    const edge = dockAt({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }, view)
    out[edge === 'top' || edge === 'bottom' ? edge : 'side'].push(r)
  }
  return out
}

/**
 * 막대(가로 left..right)가 보이는 세로 칸: 바깥 범위(창·잘라 내는 조상)에서
 * 막대와 가로로 겹치는 위쪽 가림(머리글·위 도구 막대)의 아랫변과 아래쪽 가림(바닥 칩·보기 칸·아래 도구 막대·곡선 막대)의 윗변까지.
 */
export function verticalBounds(bar: Span, bounds: Rect, covers: Covers, edge = BAR_GAP): Span {
  const across = (c: Rect) => c.left < bar.right && bar.left < c.right && c.right > c.left && c.bottom > c.top
  let top = bounds.top
  let bottom = bounds.bottom
  for (const c of covers.top) if (across(c)) top = Math.max(top, c.bottom + edge)
  for (const c of covers.bottom) if (across(c)) bottom = Math.min(bottom, c.top - edge)
  return { left: top, right: bottom }
}

const union = (a: Rect, b: Rect): Rect => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom),
})

/** 서식 막대 자리. scroll은 막대가 들어갈 칸을 만들려고 지면을 화면 아래로 옮길 거리(px, 음수면 위로) */
export type BarPlace = { left: number; top: number; below: boolean; scroll?: number }

/**
 * 서식 막대를 화면 어디에 둘지(#299·#308). 막대는 보기를 돌려도 화면에 바로 선다.
 * 상자(화면에 보이는 상자와 ⠿ 손잡이를 합친 칸)를 덮지 않는 자리를 이 차례로 찾는다:
 * 1. 상자 위(칸이 없으면 아래) — 가로는 상자 왼쪽에 맞추고, 가림(보기 칸 등)에 걸려 칸이 없으면 보이는 칸 왼쪽·오른쪽 끝으로
 * 2. 상자 옆(오른쪽, 안 되면 왼쪽) — 낮은 화면에서 위·아래 칸이 막대보다 낮을 때
 * 3. 지면을 옮기면(scroll, scrollRoom 안에서 가장 적게) 상자 위나 아래에 칸이 생기는 자리 — 상자와 막대가 함께 들어가는 칸이면
 * 어디도 안 되면 상자 왼쪽 위에서 보이는 칸 안으로 민다(상자를 덮을 수 있다).
 * 보이는 칸은 bounds(창·잘라 내는 조상)에서 막대와 가로로 겹치는 위·아래 가림을 뺀 칸이다(verticalBounds).
 */
export function placeFormatBar(
  box: Rect,
  bar: { width: number; height: number },
  bounds: Rect,
  covers: Covers,
  grip?: Rect,
  /** 지면을 화면 아래(down)·위(up)로 옮길 수 있는 거리(px). 스크롤 상자의 남은 스크롤 */
  scrollRoom: { down: number; up: number } = { down: Infinity, up: Infinity },
): BarPlace {
  const span = grip ? union(box, grip) : box
  const xIn = (want: number) => want + shiftIntoBounds({ left: want, right: want + bar.width }, bounds)
  const band = (left: number) => verticalBounds({ left, right: left + bar.width }, bounds, covers)
  const fits = (top: number, v: Span) => top >= v.left && top + bar.height <= v.right
  const xs = [...new Set([box.left - 2, bounds.left, bounds.right - bar.width].map(xIn))]
  for (const left of xs) {
    const v = band(left)
    const above = span.top - ABOVE_GAP - bar.height
    if (fits(above, v)) return { left, top: above, below: false }
    const below = span.bottom + ABOVE_GAP
    if (fits(below, v)) return { left, top: below, below: true }
  }
  for (const left of [span.right + ABOVE_GAP, span.left - ABOVE_GAP - bar.width]) {
    if (left < bounds.left || left + bar.width > bounds.right) continue
    const v = band(left)
    if (v.right - v.left < bar.height) continue
    return { left, top: Math.min(Math.max(box.top, v.left), v.right - bar.height), below: false }
  }
  let best: BarPlace | undefined
  for (const left of xs) {
    const v = band(left)
    // 옮길 거리 s의 범위: 막대가 위면 [칸 위 + 막대 − 상자 위, 칸 아래 − 상자 아래], 아래면 [칸 위 − 상자 위, 칸 아래 − 막대 − 상자 아래]
    const options = [
      { below: false, lo: v.left + bar.height + ABOVE_GAP - span.top, hi: v.right - span.bottom },
      { below: true, lo: v.left - span.top, hi: v.right - bar.height - ABOVE_GAP - span.bottom },
    ]
    for (const o of options) {
      const lo = Math.max(o.lo, -scrollRoom.up)
      const hi = Math.min(o.hi, scrollRoom.down)
      if (lo > hi) continue
      const scroll = Math.min(Math.max(0, lo), hi)
      if (best && Math.abs(best.scroll ?? 0) <= Math.abs(scroll)) continue
      const top = o.below ? span.bottom + scroll + ABOVE_GAP : span.top + scroll - ABOVE_GAP - bar.height
      best = { left, top, below: o.below, scroll }
    }
  }
  if (best) return best
  // 칸이 막대·상자·손잡이를 함께 담지 못한다(낮은 화면에서 지면 칸이 아주 낮다): 칸 안에서 손잡이를 가장 덜, 다음으로 글을 가장 덜 가리는 자리
  let fallback: { place: BarPlace; cost: [number, number] } | undefined
  for (const left of xs) {
    const v = band(left)
    for (const top of [v.left, v.right - bar.height, box.top - ABOVE_GAP - bar.height, box.bottom + ABOVE_GAP]) {
      const t = Math.max(Math.min(top, v.right - bar.height), v.left)
      const r = { left, top: t, right: left + bar.width, bottom: t + bar.height }
      const cost: [number, number] = [grip ? overlapArea(r, grip) : 0, overlapArea(r, box)]
      if (fallback && (fallback.cost[0] < cost[0] || (fallback.cost[0] === cost[0] && fallback.cost[1] <= cost[1]))) continue
      fallback = { place: { left, top: t, below: t + bar.height / 2 > (box.top + box.bottom) / 2 }, cost }
    }
  }
  return fallback!.place
}

function overlapArea(a: Rect, b: Rect): number {
  return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
}

/** ⠿ 손잡이의 화면 크기(px). 장 배율을 거꾸로 적용해 늘 이 크기로 보인다 */
export const GRIP = { width: 24, height: 36 }
/** 손잡이와 상자 사이 틈(화면 px) */
const GRIP_GAP = 2
/** 상자 왼쪽에 손잡이를 둘 칸(화면 px). 손잡이 폭에 장 가장자리 여유를 더한 값 */
const GRIP_LEFT_ROOM = 36

export type GripSide = 'left' | 'under' | 'above' | 'right' | 'inside'
type PageBox = { x: number; y: number; width: number; height: number }
/** height: ⠿의 화면 높이(px). 바깥 자리는 늘 GRIP.height, 상자 안(inside)은 남의 상자를 덮지 않을 만큼 줄 수 있다(#384) */
type Placed = { side: GripSide; x: number; y: number; height: number }
/** 장 px 사각형(상자 왼쪽 위 기준) */
type Area = { left: number; top: number; width: number; height: number }

/** 장 쪽(상자 왼쪽·아래·위·오른쪽)의 장 좌표 방향 */
const PAGE_DIR: Record<Exclude<GripSide, 'inside'>, [number, number]> = { left: [-1, 0], under: [0, 1], above: [0, -1], right: [1, 0] }
/** 화면에서 손잡이를 둘 차례: 왼쪽 → 아래 → 위 → 오른쪽 */
const SCREEN_ORDER: [number, number][] = [
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 0],
]

/** 상자 네 쪽의 손잡이 자리(장 px, 상자 왼쪽 위 기준)와 그 쪽에 장 칸이 있는지. 화면 방향 차례로 늘어놓는다 */
function gripCandidates(
  box: PageBox,
  scale: number,
  page: { width: number; height: number },
  view: ViewTransform,
  clearRight = 0,
  avoid: readonly Area[] = [],
) {
  const w = GRIP.width / scale
  const h = GRIP.height / scale
  const gap = GRIP_GAP / scale
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))
  // 장 안으로 민 상대 위치
  const dx = (want: number) => clamp(want, -box.x, page.width - w - box.x)
  const dy = (want: number) => clamp(want, -box.y, page.height - h - box.y)
  const raw: Record<Exclude<GripSide, 'inside'>, { room: boolean; x: number; y: number }> = {
    left: { room: box.x * scale >= GRIP_LEFT_ROOM, x: -w, y: dy(-gap) },
    under: { room: box.y + box.height + gap + h <= page.height, x: dx(-gap), y: box.height + gap },
    above: { room: box.y - gap - h >= 0, x: dx(-gap), y: -gap - h },
    // 오른쪽: 상자 밖으로 나온 폭 손잡이 몸(clearRight, boxHandleLayout) 너머에 선다(#349)
    right: { room: box.x + box.width + clearRight + w <= page.width, x: box.width + clearRight, y: dy(-gap) },
  }
  // 옆 상자·폭 손잡이 몸(avoid)과 겹치는 자리도 「자리 없음」이다(#360): ⠿가 그 위에 서면 그 누름을 가져간다
  const blocked = (x: number, y: number, height = h) =>
    avoid.some((o) => Math.min(x + w, o.left + o.width) - Math.max(x, o.left) > 1e-9 && Math.min(y + height, o.top + o.height) - Math.max(y, o.top) > 1e-9)
  const sides = Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k, { ...v, room: v.room && !blocked(v.x, v.y) }]),
  ) as typeof raw
  // 장 방향 → 화면 방향(보기 회전·거울의 선형 부분)
  const [a, b, c, d] = viewMatrix(view, 1, 1)
  const onScreen = (side: keyof typeof PAGE_DIR) => {
    const [px, py] = PAGE_DIR[side]
    return [Math.round(a * px + c * py), Math.round(b * px + d * py)]
  }
  const keys = Object.keys(PAGE_DIR) as (keyof typeof PAGE_DIR)[]
  const ordered = SCREEN_ORDER.map(([sx, sy]) => keys.find((k) => onScreen(k)[0] === sx && onScreen(k)[1] === sy)!)
  return { ordered: ordered.map((side) => ({ side, ...sides[side] })), inside: insideSpot(box, page, dx(0), dy(0), w, h, avoid, blocked), w, h }
}

/**
 * 바깥이 다 막혔을 때의 ⠿ 자리(장 px, 상자 기준)와 높이(장 px).
 * 상자 왼쪽 위에 제 크기로 서서 남의 상자(avoid)와 겹치지 않으면 그대로 둔다.
 * 겹치면 상자 왼쪽 세로 줄에서 남의 상자가 지나지 않는 가장 위의 제 높이 칸, 없으면 가장 긴 칸에 그 칸 높이로 줄여 선다(#384):
 * ⠿는 화면에서 고정 크기라 배율이 작으면 상자보다 높아 상자 밖으로 넘쳐 위·아래 상자의 글을 덮었다.
 * 빈 칸이 하나도 없으면(남의 상자가 상자 왼쪽을 다 덮으면) 상자 왼쪽 위에 제 크기로 선다.
 */
function insideSpot(
  box: PageBox,
  page: { width: number; height: number },
  x: number,
  y: number,
  w: number,
  h: number,
  avoid: readonly Area[],
  blocked: (x: number, y: number, height?: number) => boolean,
): { side: 'inside'; x: number; y: number; h: number } {
  if (!blocked(x, y)) return { side: 'inside', x, y, h }
  const lo = Math.max(0, -box.y)
  const hi = Math.min(box.height, page.height - box.y)
  // 상자 왼쪽 세로 줄을 가로지르는 남의 상자 세로 구간을 위에서부터 빼 나간다
  const cuts = avoid
    .filter((o) => Math.min(x + w, o.left + o.width) - Math.max(x, o.left) > 1e-9)
    .map((o) => [o.top, o.top + o.height] as const)
    .sort((a, b) => a[0] - b[0])
  const gaps: [number, number][] = []
  let at = lo
  for (const [top, bottom] of cuts) {
    if (top > at) gaps.push([at, Math.min(top, hi)])
    at = Math.max(at, bottom)
  }
  if (at < hi) gaps.push([at, hi])
  const open = gaps.filter(([a, b]) => b - a > 1e-9)
  const best = open.find(([a, b]) => b - a >= h - 1e-9) ?? open.reduce<[number, number] | undefined>((m, g) => (!m || g[1] - g[0] > m[1] - m[0] ? g : m), undefined)
  if (!best) return { side: 'inside', x, y, h }
  return { side: 'inside', x, y: best[0], h: Math.min(h, best[1] - best[0]) }
}

/**
 * ⠿ 손잡이 자리(#306·#308). 상자(장 좌표 x·y·폭·높이)에 대한 손잡이 왼쪽 위의 상대 위치(장 px)를 돌려준다.
 * 손잡이는 장(page, 장 좌표) 안에만 둔다: 장 밖은 `.page-frame`이 잘라 누를 수 없다.
 * 쪽은 화면 방향으로 고른다(보기를 돌리거나 뒤집어도): 상자 왼쪽 → 왼쪽 칸이 없으면 상자 아래 바깥(#301) →
 * 아래도 장 끝이면 상자 위 바깥 → 상자 오른쪽 → 어디도 안 되면 상자 안(insideSpot: 남의 상자를 덮지 않게 높이를 줄일 수 있다, #384).
 * 왼쪽·오른쪽에 둘 때는 세로를 장 안으로 민다.
 * hidden에 든 쪽(화면에서 가리거나 잘리는 쪽, hiddenGripSides)은 다른 쪽에 칸이 있으면 건너뛴다.
 * clearRight: 상자 오른쪽 밖으로 비워 둘 거리(장 px, 폭 손잡이 몸). 자리는 boxHandleLayout이 폭 손잡이와 함께 정한다.
 * avoid: 겹치면 그 쪽을 「자리 없음」으로 칠 사각형(장 px, 상자 기준 — 옆 상자·폭 손잡이 몸, #360).
 */
export function placeGrip(
  box: PageBox,
  scale: number,
  page: { width: number; height: number },
  view: ViewTransform = VIEW_IDENTITY,
  hidden: readonly GripSide[] = [],
  clearRight = 0,
  avoid: readonly Area[] = [],
): Placed {
  const { ordered, inside } = gripCandidates(box, scale, page, view, clearRight, avoid)
  const roomy = ordered.filter((s) => s.room)
  const pick = roomy.find((s) => !hidden.includes(s.side)) ?? roomy[0]
  if (pick) return { side: pick.side, x: pick.x, y: pick.y, height: GRIP.height }
  return { side: 'inside', x: inside.x, y: inside.y, height: inside.h * scale }
}

/** 손잡이를 고를 때 본 화면: 장(.page-frame)의 화면 왼쪽 위와 보이는 칸(bounds에서 위·아래 가림을 뺀 칸) */
export type GripArea = { frame: { left: number; top: number }; bounds: Rect; covers: Covers }

/** 장 좌표 사각형 → 화면 사각형 */
export function pageRectOnScreen(view: ViewTransform, r: PageBox, scale: number, frame: { left: number; top: number }): Rect {
  const pts = [
    [r.x, r.y],
    [r.x + r.width, r.y],
    [r.x, r.y + r.height],
    [r.x + r.width, r.y + r.height],
  ].map(([x, y]) => pageToDisplay(view, { x, y }, scale))
  const xs = pts.map((p) => p.x + frame.left)
  const ys = pts.map((p) => p.y + frame.top)
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
}

/** 화면 사각형이 보이는 칸 안에 다 들어 있는지(머리글·도구 막대·칩·보기 칸에 가리거나 지면 칸 밖으로 잘리지 않는지) */
export function insideArea(r: Rect, area: Pick<GripArea, 'bounds' | 'covers'>, slack = 0.5): boolean {
  const v = verticalBounds({ left: r.left, right: r.right }, area.bounds, area.covers, 0)
  return r.left >= area.bounds.left - slack && r.right <= area.bounds.right + slack && r.top >= v.left - slack && r.bottom <= v.right + slack
}

/** 손잡이를 두면 화면에서 가리거나 잘리는 쪽 */
export function hiddenGripSides(
  box: PageBox,
  scale: number,
  page: { width: number; height: number },
  view: ViewTransform,
  area: GripArea,
  clearRight = 0,
): GripSide[] {
  const { ordered, w, h } = gripCandidates(box, scale, page, view, clearRight)
  return ordered
    .filter((s) => !insideArea(pageRectOnScreen(view, { x: box.x + s.x, y: box.y + s.y, width: w, height: h }, scale, area.frame), area))
    .map((s) => s.side)
}
