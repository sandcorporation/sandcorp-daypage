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

/** 사각형: 손잡이 영역은 화면 px(손잡이 바깥 테두리 왼쪽 위 기준), 가릴 것은 장 px(상자 왼쪽 위 기준) */
export type HitArea = { left: number; top: number; width: number; height: number }

/** 폭 손잡이(note.css `.textbox-handle`): 상자 오른쪽 끝에서 `inset`(장 px) 안쪽, 상자 세로 가운데, 화면 12×30 */
export const WIDTH_HANDLE = { inset: 4, width: 12, height: 30 }
/** 넓힌 누르는 영역(#337): 상자 오른쪽 가장자리 바깥으로 손가락 크기(36×44) */
export const WIDTH_HIT: HitArea = { left: 4, top: -7, width: 36, height: 44 }

const areaOf = (r: HitArea) => Math.max(0, r.width) * Math.max(0, r.height)

/** 넓힌 영역 z에서 사각형 o를 뺀 조각(o의 왼쪽·오른쪽·위·아래) 가운데 가장 큰 것. 겹치지 않으면 z 그대로 */
function carve(z: HitArea, o: HitArea): HitArea {
  const zr = z.left + z.width
  const zb = z.top + z.height
  const or = o.left + o.width
  const ob = o.top + o.height
  if (areaOf(z) === 0 || or <= z.left || o.left >= zr || ob <= z.top || o.top >= zb) return z
  const pieces: HitArea[] = [
    { left: z.left, top: z.top, width: Math.min(o.left, zr) - z.left, height: z.height },
    { left: Math.max(or, z.left), top: z.top, width: zr - Math.max(or, z.left), height: z.height },
    { left: z.left, top: z.top, width: z.width, height: Math.min(o.top, zb) - z.top },
    { left: z.left, top: Math.max(ob, z.top), width: z.width, height: zb - Math.max(ob, z.top) },
  ]
  const best = pieces.reduce((a, b) => (areaOf(b) > areaOf(a) ? b : a))
  return areaOf(best) > 0 ? best : { left: z.left, top: z.top, width: 0, height: 0 }
}

/**
 * 폭 손잡이의 넓힌 누르는 영역(#342). 상자 바깥의 다른 누를 것을 덮지 않게 줄인다:
 * - ⠿(옮기기) 손잡이: 상자 오른쪽에 서면(보기를 돌렸거나 상자가 장 왼쪽 끝, placeGrip) 넓힌 영역이 ⠿를 덮어 ⠿를 눌러도 폭만 바뀌었다.
 * - 옆 상자: 오른쪽에 붙은 상자의 왼쪽 글을 덮어 그 글을 누르거나 끌면 이 상자에 들어가거나 이 상자 폭이 바뀌었다.
 *   붙은 상자 사이에서는 영역을 줄인다(다른 상자 글을 누른 것이 이긴다).
 * 가릴 것마다 넓힌 영역에서 그것을 뺀 조각 가운데 가장 큰 것만 남긴다. 남을 조각이 없으면 넓히지 않는다(폭 0).
 * 모두 같은 장 좌표 안에 있어 보기 회전·거울과 상관없이 장 좌표로 견준다.
 * box: 상자 폭·높이(장 px), avoid: 가릴 것(상자 왼쪽 위 기준 장 px). 돌려주는 값은 손잡이 바깥 테두리 기준 화면 px.
 */
export function widthHitArea(box: { width: number; height: number }, scale: number, avoid: readonly HitArea[]): HitArea {
  // 손잡이 기준 화면 px로: 손잡이 왼쪽 = 상자 폭 - inset, 세로 가운데 = 상자 높이/2(transform-origin 0 50%)
  const toHandle = (o: HitArea): HitArea => ({
    left: (o.left - (box.width - WIDTH_HANDLE.inset)) * scale,
    top: (o.top - box.height / 2) * scale + WIDTH_HANDLE.height / 2,
    width: o.width * scale,
    height: o.height * scale,
  })
  return avoid.reduce((z, o) => carve(z, toHandle(o)), WIDTH_HIT)
}
