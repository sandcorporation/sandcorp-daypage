/**
 * 글 상자의 옮기기(⠿)·폭 손잡이를 언제 보이나(#326).
 * - `shown`: 늘 보인다. 지금 쓰는(누른) 상자, 선택 도구로 고른 상자, 서식 막대가 열린 상자, 끄는 중인 상자.
 * - `hover`: 마우스를 올렸을 때만 보인다. 올릴 수 있는 입력(마우스·트랙패드)에서 나머지 상자.
 * - `hidden`: 보이지 않는다. 올릴 수 없는 입력(손가락·펜)에서는 고르지 않은 상자에 손잡이를 띄우지 않는다:
 *   모든 상자에 띄우면 어느 손잡이가 어느 상자 것인지 구별되지 않아 옆 상자에 서식이 걸린다.
 * 폭 손잡이의 넓힌 누르는 영역(note.css `.textbox-handle::before`, #337)도 `shown`·마우스를 올린 `hover`에서만 살아 있다.
 */
export type BoxHandles = 'shown' | 'hover' | 'hidden'

export function boxHandles(s: {
  /** 글씨·선택 도구이고 읽기 전용이 아니다 */
  interactive: boolean
  /** 마우스 올림이 있는 입력이다(`(hover: hover)`) */
  canHover: boolean
  /** 편집기에 초점이 있다(이 상자를 쓰는 중) */
  focused: boolean
  /** 선택 도구로 골랐다 */
  picked: boolean
  formatOpen: boolean
  dragging: boolean
}): BoxHandles {
  if (!s.interactive) return 'hidden'
  if (s.focused || s.picked || s.formatOpen || s.dragging) return 'shown'
  return s.canHover ? 'hover' : 'hidden'
}
