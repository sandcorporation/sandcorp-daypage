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

/** 글 상자 요소의 offset* 값(장 px, 지면 배율·보기 회전 전) */
export type OffsetBox = { offsetLeft: number; offsetTop: number; offsetWidth: number; offsetHeight: number }

/**
 * 옆 상자 자리를 손잡이 자리와 같은 좌표(상자 모델 x·y, 장 px)로 잰다(#376).
 * `.textbox`는 테두리만큼 왼쪽·위로 당겨(note.css `margin: -2px 0 0 -2px`) offsetLeft·offsetTop이 모델 x·y보다 작다.
 * 옆 상자의 offset을 그대로 모델 x와 견주면 같은 왼쪽에서 시작한 위·아래 상자가 이 상자보다 왼쪽으로 튀어나온 것처럼 보여
 * ⠿의 왼쪽 자리가 막혔다. 두 요소의 offset 차에 이 상자의 모델 자리(at)를 더해 margin을 지운다.
 */
export function neighborRects(self: OffsetBox, at: { x: number; y: number }, others: readonly OffsetBox[]): HitArea[] {
  return others.map((o) => ({
    left: o.offsetLeft - self.offsetLeft + at.x,
    top: o.offsetTop - self.offsetTop + at.y,
    width: o.offsetWidth,
    height: o.offsetHeight,
  }))
}

export type HandleLayout = {
  /** ⠿ 자리(placeGrip, 장 px, 상자 기준)와 화면 높이(px, inside에서 줄 수 있다 #384) */
  grip: { side: GripSide; x: number; y: number; height: number }
  /** 폭 손잡이 몸(장 px, 상자 기준). 크기는 늘 화면 12×30 */
  body: HitArea
  /** 넓힌 누르는 영역(화면 px, 몸 바깥 테두리 기준) */
  hit: HitArea
  /** 몸이 상자 오른쪽 밖으로 나온 거리(장 px). ⠿가 오른쪽에 서면 그 너머에 선다 */
  clearRight: number
}

/** 상자 바깥 테두리에서 글이 시작하는 거리(장 px): 상자 테두리 2 + 글 여백 6(note.css `.textbox`·`.textbox-editor`). 이 안쪽이 자기 글 자리다 */
export const TEXT_INSET = 8

const hits = (a: HitArea, b: HitArea) =>
  Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left) > 1e-9 && Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top) > 1e-9
const within = (a: HitArea, b: HitArea) =>
  a.left >= b.left - 1e-9 && a.top >= b.top - 1e-9 && a.left + a.width <= b.left + b.width + 1e-9 && a.top + a.height <= b.top + b.height + 1e-9

/**
 * 글 상자 손잡이 셋(폭 손잡이 몸·그 넓힌 누르는 영역·⠿)의 자리를 함께 정한다(#349·#360, 앞선 결함 #337·#342).
 * 서로, 옆 상자의 글, 자기 글(상자에서 TEXT_INSET 안쪽)을 덮지 않고(누름을 엉뚱한 것이 가져가지 않는다), 장 밖으로 잘리지 않는다:
 * 옆 상자는 사방으로 NEIGHBOR_GAP만큼 넓혀 견준다(맞붙지 않게 틈을 둔다).
 * 1. 몸: 아래 자리를 차례로 보고, 상자 오른쪽 가장자리 근처(왼쪽 끝 ≥ 상자 폭 − 몸 폭 − TEXT_INSET)에서 장 안에 다 들어가며
 *    옆 상자·자기 글과 겹치지 않는 첫 자리에 선다(크기는 줄이지 않는다, 상자 왼쪽 절반으로는 가지 않는다 #368).
 *    ① 상자 오른쪽 끝에서 inset 안쪽에서 시작해 바깥으로 ② ①이 막히면 오른쪽 끝을 옆 상자 왼쪽(틈 포함)·장 오른쪽 끝까지 당긴 자리.
 *       당기는 끝은 상자 오른쪽 가장자리 너머에서 시작하는 상자만 본다(위·아래 상자가 이 상자 밑으로 뻗어도 그 왼쪽 끝으로 당기지 않는다)
 *    ③ 상자 아래 바깥, 오른쪽 끝에 맞춰 ④ 상자 위 바깥, 오른쪽 끝에 맞춰.
 *    어디도 안 되면 ②를 상자 오른쪽 끝에서 틈만큼 안쪽까지만 당기고 장 안으로 민다: 옆 상자가 이 상자를 덮고 있으면 비켜 설 곳이 없으니 누를 길을 지킨다.
 * 2. ⠿: placeGrip. 옆 상자(넓히지 않은 칸)·몸과 겹치는 자리는 「자리 없음」으로 친다. 오른쪽에 서면 몸이 상자 밖으로 나온 몫(clearRight) 너머에 선다.
 * 3. 넓힌 영역: WIDTH_HIT에서 ⠿·옆 상자·자기 글을 뺀 조각 가운데 가장 큰 것(carve). 남을 조각이 없으면 넓히지 않는다(폭 0).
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
  const pageArea = { left: -box.x, top: -box.y, width: s.page.width, height: s.page.height }
  const ownText = { left: TEXT_INSET, top: 0, width: Math.max(0, box.width - 2 * TEXT_INSET), height: box.height }
  const width = WIDTH_HANDLE.width / scale
  const height = WIDTH_HANDLE.height / scale
  // 상자 세로 가운데. 장 위·아래 끝에 닿은 낮은 상자에서는 장 안으로 민다
  const mid = Math.min(Math.max(box.height / 2 - height / 2, -box.y), s.page.height - box.y - height)
  const want = box.width - WIDTH_HANDLE.inset
  const pageRight = s.page.width - box.x
  // 몸 오른쪽 끝을 이보다 왼쪽으로 당기면 자기 글을 덮거나 상자 왼쪽으로 넘어간다(#368)
  const nearRight = box.width - TEXT_INSET
  // 몸 줄에 걸쳐 ① 자리를 가로막는 상자
  const blockers = neighbors.filter((o) => o.top < mid + height && o.top + o.height > mid && o.left + o.width > want)
  const stop = blockers.reduce((m, o) => Math.min(m, o.left), Math.min(want + width, pageRight))
  // ②는 오른쪽 가장자리 너머에서 시작하는 상자(옆 상자)까지만 당긴다. 위·아래에서 이 상자 밑으로 뻗은 상자의 왼쪽 끝은 비켜 설 곳이 아니다(#368)
  const limit = blockers.filter((o) => o.left >= nearRight - 1e-9).reduce((m, o) => Math.min(m, o.left), Math.min(want + width, pageRight))
  const at = (right: number, top: number): HitArea => ({ left: right - width, top, width, height })
  const candidates = [at(want + width, mid), at(limit, mid), at(box.width, box.height + pad), at(box.width, -pad - height)]
  const free = (b: HitArea) =>
    b.left >= nearRight - width - 1e-9 && within(b, pageArea) && !hits(b, ownText) && !neighbors.some((o) => hits(b, o))
  const body = candidates.find(free) ?? at(Math.min(pageRight, Math.min(want + width, Math.max(stop, box.width - pad))), mid)
  const clearRight = body.top === mid ? Math.max(0, body.left + width - box.width) : 0
  // ⠿는 옆 상자 그 자체와 견준다: 틈까지 넓히면 맞붙은 상자 곁에서 위·아래 자리까지 모서리 몇 px로 막혀 ⠿가 자기 글 위로 밀린다
  const grip = placeGrip(box, scale, s.page, s.view, s.hidden, clearRight, [body, ...(s.neighbors ?? [])])
  const toBody = (o: HitArea): HitArea => ({
    left: (o.left - body.left) * scale,
    top: (o.top - body.top) * scale,
    width: o.width * scale,
    height: o.height * scale,
  })
  const avoid = [{ left: grip.x, top: grip.y, width: GRIP.width / scale, height: grip.height / scale }, ownText, ...neighbors]
  const hit = avoid.reduce((z, o) => carve(z, toBody(o)), WIDTH_HIT)
  return { grip, body, hit, clearRight }
}
