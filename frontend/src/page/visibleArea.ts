import { sortCovers, type Covers, type Rect } from './formatBarPlacement'

/**
 * 지면 위에 떠 있는 것(서식 막대·⠿ 손잡이)이 보이고 눌리는 칸을 화면에서 읽는 한 곳(#308).
 * 자리 계산은 formatBarPlacement의 순수 함수가 하고, 여기서는 화면의 사각형만 모은다.
 */

/**
 * 요소가 보일 수 있는 범위: 화면과, 넘침을 잘라 내는 조상들이 겹친 영역(안쪽 edge px).
 * 지면 보이는 칸에서는 요소의 scroll-margin(떠 있는 도구 막대 몫)만큼 더 비켜선다.
 */
export function visibleBounds(el: HTMLElement, edge = 8): Rect {
  let left = edge
  let right = window.innerWidth - edge
  let top = edge
  let bottom = window.innerHeight - edge
  const style = getComputedStyle(el)
  for (let p = el.parentElement; p; p = p.parentElement) {
    const ps = getComputedStyle(p)
    const r = p.getBoundingClientRect()
    const viewport = p.classList.contains('page-viewport')
    if (ps.overflowX !== 'visible') {
      // 세로 스크롤 막대 자리는 뺀다
      const innerRight = p.clientWidth ? r.left + p.clientLeft + p.clientWidth : r.right
      left = Math.max(left, r.left + ((viewport && parseFloat(style.scrollMarginLeft)) || edge))
      right = Math.min(right, innerRight - ((viewport && parseFloat(style.scrollMarginRight)) || edge))
    }
    if (ps.overflowY !== 'visible') {
      top = Math.max(top, r.top + edge)
      bottom = Math.min(bottom, r.bottom - edge)
    }
  }
  return { left, right, top, bottom }
}

/**
 * 화면 위·아래 가장자리에 떠 있는 것(보이는 칸의 세로 끝을 깎는다): 머리글·도구 막대·바닥 칩·보기 칸·곡선 막대.
 * 위·아래는 붙임 저장값(data-dock)이 아니라 화면에 놓인 자리로 가른다(#319, sortCovers).
 */
export function floatingCovers(): Covers {
  const rects = [...document.querySelectorAll('.note-header, .toolbar, .bottom-area > *, .curve-bar')].map((e) => e.getBoundingClientRect())
  const { top, bottom } = sortCovers({ width: window.innerWidth, height: window.innerHeight }, rects)
  return { top, bottom }
}
