import { expect, test } from 'vitest'
import { boxHandleLayout, NEIGHBOR_GAP, WIDTH_HANDLE, WIDTH_HIT, type HandleLayout, type HitArea } from './boxHandles'
import { GRIP } from './formatBarPlacement'
import { PAGE_HEIGHT, PAGE_WIDTH } from './geometry'
import type { Rotation } from './viewTransform'

const PAGE = { width: PAGE_WIDTH, height: PAGE_HEIGHT }
type R = { left: number; top: number; right: number; bottom: number }

const rect = (r: HitArea): R => ({ left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height })
/** 손잡이 몸(장 px, 상자 기준) */
const bodyOf = (l: HandleLayout) => rect(l.body)
/** ⠿(장 px, 상자 기준) */
const gripOf = (l: HandleLayout, scale: number) => rect({ left: l.grip.x, top: l.grip.y, width: GRIP.width / scale, height: GRIP.height / scale })
/** 넓힌 누르는 영역: 손잡이 몸 바깥 테두리 기준 화면 px → 장 px(상자 기준) */
const hitOf = (l: HandleLayout, scale: number) =>
  rect({ left: l.body.left + l.hit.left / scale, top: l.body.top + l.hit.top / scale, width: l.hit.width / scale, height: l.hit.height / scale })
const overlaps = (a: R, b: R) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1e-9 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1e-9

const W = 400
const XS = { '장 왼쪽 끝': 0, 가운데: (PAGE_WIDTH - W) / 2, '장 오른쪽 끝': PAGE_WIDTH - W }
const YS = { '장 위 끝': 0, 가운데: 1184, '장 아래 끝': PAGE_HEIGHT - 120 }
const SCALES = [0.2, 0.35, 0.5, 0.7, 1, 2]

/** 겹침 표 ①: ⠿가 어느 쪽에 서도 몸∩⠿ = ∅, 넓힌 영역∩⠿ = ∅, 몸은 늘 12×30(화면 px) */
const gripCases = Object.entries(XS).flatMap(([xn, x]) =>
  Object.entries(YS).flatMap(([yn, y]) =>
    ([0, 90, 180, 270] as Rotation[]).flatMap((rotation) =>
      [false, true].flatMap((mirror) => SCALES.flatMap((scale) => [24, 40, 120].map((height) => ({ at: `${xn}·${yn}`, x, y, rotation, mirror, scale, height })))),
    ),
  ),
)
test.each(gripCases)('$at · 보기 $rotation° 거울 $mirror · 배율 $scale · 높이 $height: 폭 손잡이와 ⠿가 겹치지 않는다', ({ x, y, rotation, mirror, scale, height }) => {
  const box = { x, y, width: W, height }
  const l = boxHandleLayout({ box, scale, page: PAGE, view: { rotation, mirror } })
  expect(overlaps(bodyOf(l), gripOf(l, scale))).toBe(false)
  expect(overlaps(hitOf(l, scale), gripOf(l, scale))).toBe(false)
  expect(l.body.width * scale).toBeCloseTo(WIDTH_HANDLE.width)
  expect(l.body.height * scale).toBeCloseTo(WIDTH_HANDLE.height)
  // ⠿는 장 안에 선다(장 밖은 잘린다)
  if (l.grip.side === 'right') expect(box.x + l.grip.x + GRIP.width / scale).toBeLessThanOrEqual(PAGE_WIDTH + 1e-9)
  // 옆에 아무것도 없으면 몸은 상자 오른쪽 끝에서 inset 안쪽에서 시작해 바깥으로 나온다
  expect(l.body.left).toBeCloseTo(W - WIDTH_HANDLE.inset)
  // ⠿가 상자 오른쪽이 아니면 #337 그대로 넓힌다
  if (l.grip.side !== 'right') expect(l.hit).toEqual(WIDTH_HIT)
})

test('⠿가 오른쪽에 서면(보기 180°) 폭 손잡이 몸 바깥으로 비켜 선다', () => {
  for (const scale of SCALES) {
    const l = boxHandleLayout({ box: { x: 0, y: 1184, width: W, height: 40 }, scale, page: PAGE, view: { rotation: 180, mirror: false } })
    expect(l.grip.side).toBe('right')
    expect(l.grip.x).toBeGreaterThanOrEqual(bodyOf(l).right - 1e-9)
    expect(l.clearRight).toBeCloseTo(bodyOf(l).right - W)
  }
})

test('⠿가 오른쪽에 서면 넓힌 영역은 그대로 넓다(⠿가 비켜 서서 깎을 것이 없다)', () => {
  const l = boxHandleLayout({ box: { x: 0, y: 1184, width: W, height: 40 }, scale: 1, page: PAGE, view: { rotation: 180, mirror: false } })
  expect(l.hit.width * l.hit.height).toBeGreaterThan(0)
  expect(overlaps(hitOf(l, 1), gripOf(l, 1))).toBe(false)
})

test('⠿가 왼쪽·아래·위에 서면 넓힌 영역은 #337 그대로다', () => {
  const l = boxHandleLayout({ box: { x: 300, y: 1184, width: W, height: 40 }, scale: 1, page: PAGE })
  expect(l.grip.side).toBe('left')
  expect(l.hit).toEqual(WIDTH_HIT)
})

/** 겹침 표 ②: 오른쪽에 붙은 상자 — 몸∩옆 상자 = ∅, 넓힌 영역∩옆 상자 = ∅, 몸은 줄지 않고 상자 안쪽으로 들어온다 */
const neighborCases = [0, 1, 3, 4, 8, 10].flatMap((gap) => SCALES.flatMap((scale) => [-20, 0, 20].map((dy) => ({ gap, scale, dy }))))
test.each(neighborCases)('간격 $gap(화면 px) · 배율 $scale · 세로 어긋남 $dy: 손잡이 몸과 누르는 영역이 오른쪽 상자를 덮지 않는다', ({ gap, scale, dy }) => {
  const box = { x: 300, y: 1184, width: W, height: 40 }
  const next = { left: W + gap / scale, top: dy, width: 300, height: 40 }
  const l = boxHandleLayout({ box, scale, page: PAGE, neighbors: [next] })
  // 옆 상자를 틈만큼 넓힌 칸과도 겹치지 않는다(맞붙으면 터치 대상 보정이 옆 상자 글 누름을 손잡이로 옮긴다)
  const near = rect({ left: next.left - NEIGHBOR_GAP / scale, top: next.top - NEIGHBOR_GAP / scale, width: next.width + (2 * NEIGHBOR_GAP) / scale, height: next.height + (2 * NEIGHBOR_GAP) / scale })
  expect(overlaps(bodyOf(l), near)).toBe(false)
  expect(overlaps(hitOf(l, scale), near)).toBe(false)
  expect(l.body.width * scale).toBeCloseTo(WIDTH_HANDLE.width)
  // 상자 안쪽으로 들여도 몸 오른쪽 끝은 상자 오른쪽 끝에서 틈 안쪽에 있다(누를 길이 남는다)
  expect(bodyOf(l).right).toBeGreaterThanOrEqual(W - NEIGHBOR_GAP / scale - 1e-9)
})

test('붙은 상자 사이에서 ⠿가 오른쪽에 서도 몸·⠿·옆 상자가 서로 겹치지 않는다', () => {
  for (const scale of SCALES) {
    const box = { x: 0, y: 1184, width: W, height: 40 }
    const next = { left: W, top: 0, width: 300, height: 40 }
    const l = boxHandleLayout({ box, scale, page: PAGE, view: { rotation: 180, mirror: false }, neighbors: [next] })
    expect(overlaps(bodyOf(l), rect(next))).toBe(false)
    expect(overlaps(bodyOf(l), gripOf(l, scale))).toBe(false)
  }
})

test('멀리 떨어진 상자·세로로 비켜 선 상자는 손잡이를 옮기지 않는다', () => {
  const box = { x: 300, y: 1184, width: W, height: 40 }
  const alone = boxHandleLayout({ box, scale: 1, page: PAGE })
  expect(boxHandleLayout({ box, scale: 1, page: PAGE, neighbors: [{ left: 480, top: 0, width: 300, height: 40 }] })).toEqual(alone)
  expect(boxHandleLayout({ box, scale: 1, page: PAGE, neighbors: [{ left: W, top: 100, width: 300, height: 40 }] })).toEqual(alone)
  expect(alone.hit).toEqual(WIDTH_HIT)
})

test('상자를 덮은 상자: 몸은 상자 오른쪽 끝 안에 머물러 누를 길이 남는다', () => {
  const l = boxHandleLayout({ box: { x: 300, y: 1184, width: W, height: 40 }, scale: 1, page: PAGE, neighbors: [{ left: 200, top: 0, width: 300, height: 40 }] })
  expect(bodyOf(l).right).toBeCloseTo(W - NEIGHBOR_GAP)
  expect(l.body.width).toBeCloseTo(WIDTH_HANDLE.width)
})
