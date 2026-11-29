import { pressAction } from './penOnly'

/**
 * 글씨·선택 도구로 글 상자 근처를 누른 곳(#377). `frame`은 편집기 밖의 상자 테두리·여백(쓰는 이 이름표·글자 수 등 상자 안의 다른 것 포함).
 * `grip`은 ⠿, `width-handle`은 폭 손잡이(넓힌 누르는 영역 포함), `paper`는 상자 밖 지면.
 */
export type BoxPressPlace = 'editor' | 'frame' | 'grip' | 'width-handle' | 'paper'
export type BoxPressInput = 'mouse' | 'touch' | 'pen'

/**
 * 누른 뒤 초점이 갈 곳.
 * - `editor`: 편집기가 스스로 초점을 받고 누른 자리에 커서를 둔다(브라우저 기본 동작)
 * - `nearest`: 그 상자 편집기에 초점을 주고 누른 자리에서 가장 가까운 글자 자리에 커서를 둔다
 * - `handle`: 손잡이가 끌기·서식을 맡는다(초점을 가져가지 않는다)
 * - `tool`: 지면 도구가 맡는다(글씨 도구면 그 자리에 새 상자)
 * - `pan`: 화면만 옮긴다(펜을 쓴 뒤의 손가락)
 *
 * 어느 쪽이든 「초점이 아무 데도 없어 친 글이 사라지는」 곳은 없다. 상자 테두리를 눌렀을 때 초점이 body로 가 친 글이 사라졌다(#377).
 * 장 좌표로 판정하므로 보기 회전과 상관없다.
 */
export type BoxPressFocus = 'editor' | 'nearest' | 'handle' | 'tool' | 'pan'

export function focusOnPress(place: BoxPressPlace, input: BoxPressInput, fingerScrolls: boolean): BoxPressFocus {
  if (place === 'grip' || place === 'width-handle') return pressAction(input, fingerScrolls, 'handle') === 'pan' ? 'pan' : 'handle'
  if (place === 'editor') return 'editor'
  if (pressAction(input, fingerScrolls, 'paper') === 'pan') return 'pan'
  return place === 'frame' ? 'nearest' : 'tool'
}

type Pt = { x: number; y: number }
type Rect = { left: number; top: number; right: number; bottom: number }

/**
 * 테두리·여백을 누른 자리(화면 px)를 편집기 글 자리 안으로 끌어들인 점: 이 점에서 가장 가까운 글자 자리에 커서를 둔다.
 * `rect`는 편집기의 화면 사각형(보기를 90° 단위로 돌려도 축에 맞는 사각형), `inset`은 안쪽으로 들일 거리(화면 px, 글 여백).
 */
export function caretPoint(p: Pt, rect: Rect, inset: number): Pt {
  const inside = (v: number, lo: number, hi: number) => {
    const a = Math.min(lo + inset, (lo + hi) / 2)
    const b = Math.max(hi - inset, (lo + hi) / 2)
    return Math.min(Math.max(v, a), b)
  }
  return { x: inside(p.x, rect.left, rect.right), y: inside(p.y, rect.top, rect.bottom) }
}
