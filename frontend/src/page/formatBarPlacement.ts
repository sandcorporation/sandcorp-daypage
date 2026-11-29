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

const overlaps = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** 가로 자리 left에서 세로 자리를 정한다: 상자 위(칸이 없으면 아래), 보이는 세로 칸 안으로 */
function placeAt(left: number, box: Rect, bar: { width: number; height: number }, bounds: Rect, covers: Covers) {
  const v = verticalBounds({ left, right: left + bar.width }, bounds, covers)
  const below = box.top - v.left < bar.height + ABOVE_GAP
  const wantTop = below ? box.bottom + ABOVE_GAP : box.top - ABOVE_GAP - bar.height
  const top = wantTop + shiftIntoBounds({ left: wantTop, right: wantTop + bar.height }, v)
  return { left, top, below }
}

/**
 * 서식 막대를 화면 어디에 둘지(#299). 막대는 보기를 돌려도 화면에 바로 선다.
 * 상자(화면에 보이는 상자와 옮기기 손잡이를 합친 칸) 왼쪽 위에 맞춰 두고, 위에 막대가 들어갈 칸이 없으면 아래에 둔다.
 * 가로는 bounds 안으로, 세로는 그 가로 자리에서 가림을 뺀 보이는 칸 안으로 민다. 칸보다 크면 왼쪽·위 끝을 맞춘다.
 * 칸이 좁아 밀린 막대가 손잡이(grip)를 덮으면 손잡이 오른쪽(안 되면 왼쪽)으로 비켜선다: 손잡이를 뗀 손가락의 누르기가 막대 단추에 떨어지지 않게.
 */
export function placeFormatBar(box: Rect, bar: { width: number; height: number }, bounds: Rect, covers: Covers, grip?: Rect) {
  const span = grip ? { ...box, top: Math.min(box.top, grip.top), bottom: Math.max(box.bottom, grip.bottom) } : box
  const at = (want: number) => placeAt(want + shiftIntoBounds({ left: want, right: want + bar.width }, bounds), span, bar, bounds, covers)
  const p = at(box.left - 2)
  const hits = (q: { left: number; top: number }) => !!grip && overlaps(grip, { left: q.left, top: q.top, right: q.left + bar.width, bottom: q.top + bar.height })
  if (!hits(p)) return p
  for (const want of [grip!.right + ABOVE_GAP, grip!.left - ABOVE_GAP - bar.width]) {
    const q = at(want)
    if (!hits(q)) return q
  }
  return p
}
