import { GRIP, placeGrip, type GripSide } from './formatBarPlacement'
import type { ViewTransform } from './viewTransform'

/**
 * 글 상자의 옮기기(⠿)·폭 손잡이를 언제 보이나(#326).
 * - `shown`: 늘 보인다. 지금 쓰는(누른) 상자, 선택 도구로 고른 상자, 서식 막대가 열린 상자, 끄는 중인 상자.
 * - `hover`: 마우스를 올렸을 때만 보인다. 올릴 수 있는 입력(마우스·트랙패드)에서 나머지 상자.
 * - `hidden`: 보이지 않는다. 올릴 수 없는 입력(손가락·펜)에서는 고르지 않은 상자에 손잡이를 띄우지 않는다:
 *   모든 상자에 띄우면 어느 손잡이가 어느 상자 것인지 구별되지 않아 옆 상자에 서식이 걸린다.
 * 폭 손잡이의 넓힌 누르는 영역(note.css `.textbox-handle::before`, #337, 자리는 boxHandleLayout)도 `shown`·마우스를 올린 `hover`에서만 살아 있다.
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

/** 사각형: 넓힌 누르는 영역은 화면 px(손잡이 몸 바깥 테두리 왼쪽 위 기준), 나머지는 장 px(상자 왼쪽 위 기준) */
export type HitArea = { left: number; top: number; width: number; height: number }

/** 폭 손잡이 몸: 옆에 아무것도 없으면 상자 오른쪽 끝에서 `inset`(장 px) 안쪽에서 시작, 상자 세로 가운데, 화면 12×30 */
export const WIDTH_HANDLE = { inset: 4, width: 12, height: 30 }
/** 넓힌 누르는 영역(#337): 손잡이 몸 기준, 바깥으로 손가락 크기(36×44) */
export const WIDTH_HIT: HitArea = { left: 4, top: -7, width: 36, height: 44 }

/** 옆 상자와 비워 둘 틈(화면 px). 손잡이가 옆 상자 글에 맞붙으면 Chromium 터치 대상 보정이 그 글 왼쪽 1~2px 누름을 손잡이로 옮긴다(#349) */
export const NEIGHBOR_GAP = 4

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

type PageBox = { x: number; y: number; width: number; height: number }

export type HandleLayout = {
  /** ⠿ 자리(placeGrip, 장 px, 상자 기준) */
  grip: { side: GripSide; x: number; y: number }
  /** 폭 손잡이 몸(장 px, 상자 기준). 크기는 늘 화면 12×30 */
  body: HitArea
  /** 넓힌 누르는 영역(화면 px, 몸 바깥 테두리 기준) */
  hit: HitArea
  /** 몸이 상자 오른쪽 밖으로 나온 거리(장 px). ⠿가 오른쪽에 서면 그 너머에 선다 */
  clearRight: number
}

/**
 * 글 상자 손잡이 셋(폭 손잡이 몸·그 넓힌 누르는 영역·⠿)의 자리를 함께 정한다(#349, 앞선 결함 #337·#342).
 * 서로, 그리고 오른쪽에 붙은 옆 상자의 글을 덮지 않는다(누름을 엉뚱한 것이 가져가지 않는다):
 * 옆 상자는 사방으로 NEIGHBOR_GAP만큼 넓혀 견준다(맞붙지 않게 틈을 둔다).
 * 1. 몸: 상자 오른쪽 끝에서 inset 안쪽에서 시작해 바깥으로 나온다. 몸의 세로 범위에 걸린 옆 상자가 그 자리에 오면
 *    옆 상자 왼쪽(틈 포함)까지 상자 안쪽으로 들인다(크기는 줄이지 않는다). 다만 상자 오른쪽 끝에서 틈만큼보다 더 안으로는 들이지 않는다:
 *    옆 상자가 이 상자를 덮고 있으면 비켜 설 곳이 없으니 상자 끝에 남겨 누를 길을 지킨다.
 * 2. ⠿: placeGrip. 오른쪽에 서면 몸이 상자 밖으로 나온 몫(clearRight) 너머에 선다.
 * 3. 넓힌 영역: WIDTH_HIT에서 ⠿와 옆 상자를 뺀 조각 가운데 가장 큰 것(carve). 남을 조각이 없으면 넓히지 않는다(폭 0).
 * 모두 같은 장 좌표 안에 있어 보기 회전·거울과 상관없이 장 좌표로 견준다. CSS(note.css `.textbox-handle`)는 이 결과만 그린다.
 * neighbors: 같은 지면의 다른 상자(장 px, 상자 왼쪽 위 기준).
 */
export function boxHandleLayout(s: {
  box: PageBox
  scale: number
  page: { width: number; height: number }
  view?: ViewTransform
  hidden?: readonly GripSide[]
  neighbors?: readonly HitArea[]
}): HandleLayout {
  const { box, scale } = s
  const pad = NEIGHBOR_GAP / scale
  const neighbors = (s.neighbors ?? []).map((o) => ({ left: o.left - pad, top: o.top - pad, width: o.width + 2 * pad, height: o.height + 2 * pad }))
  const width = WIDTH_HANDLE.width / scale
  const height = WIDTH_HANDLE.height / scale
  const top = box.height / 2 - height / 2
  const want = box.width - WIDTH_HANDLE.inset
  const limit = neighbors
    .filter((o) => o.top < top + height && o.top + o.height > top && o.left + o.width > want)
    .reduce((m, o) => Math.min(m, o.left), want + width)
  const right = Math.min(want + width, Math.max(limit, box.width - pad))
  const body = { left: right - width, top, width, height }
  const clearRight = Math.max(0, right - box.width)
  const grip = placeGrip(box, scale, s.page, s.view, s.hidden, clearRight)
  const toBody = (o: HitArea): HitArea => ({
    left: (o.left - body.left) * scale,
    top: (o.top - body.top) * scale,
    width: o.width * scale,
    height: o.height * scale,
  })
  const avoid = [{ left: grip.x, top: grip.y, width: GRIP.width / scale, height: GRIP.height / scale }, ...neighbors]
  const hit = avoid.reduce((z, o) => carve(z, toBody(o)), WIDTH_HIT)
  return { grip, body, hit, clearRight }
}
