/** 서식 막대와 글 상자 사이 틈 + 여유(px) */
const BAR_GAP = 8

type Span = { left: number; right: number }

/** 한 축의 범위(화면 px) 밖으로 나간 요소를 안으로 밀 거리. 범위보다 길면 시작(왼쪽·위) 끝을 맞춘다. */
export function shiftIntoBounds(rect: Span, bounds: Span): number {
  if (rect.right > bounds.right) return Math.max(bounds.right - rect.right, bounds.left - rect.left)
  return rect.left < bounds.left ? bounds.left - rect.left : 0
}

/** 장 위쪽 끝에서 상자까지(화면 px)가 막대의 실제 높이보다 좁으면 상자 아래에 띄운다. */
export function formatBarBelow(boxTop: number, barHeight: number): boolean {
  return boxTop < barHeight + BAR_GAP
}
