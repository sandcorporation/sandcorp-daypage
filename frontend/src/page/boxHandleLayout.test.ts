import { expect, test } from 'vitest'
import { boxHandleLayout, NEIGHBOR_GAP, neighborRects, TEXT_INSET, WIDTH_HANDLE, WIDTH_HIT, type HandleLayout, type HitArea, type OffsetBox } from './boxHandles'
import { GRIP } from './formatBarPlacement'
import { PAGE_HEIGHT, PAGE_WIDTH } from './geometry'
import type { Rotation } from './viewTransform'

const PAGE = { width: PAGE_WIDTH, height: PAGE_HEIGHT }
type R = { left: number; top: number; right: number; bottom: number }

const rect = (r: HitArea): R => ({ left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height })
/** 손잡이 몸(장 px, 상자 기준) */
const bodyOf = (l: HandleLayout) => rect(l.body)
/** ⠿(장 px, 상자 기준) */
const gripOf = (l: HandleLayout, scale: number) => rect({ left: l.grip.x, top: l.grip.y, width: GRIP.width / scale, height: l.grip.height / scale })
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
  // 몸은 장 안에 다 들어 있다(장 밖은 잘린다, #360)
  expect(box.x + l.body.left + l.body.width).toBeLessThanOrEqual(PAGE_WIDTH + 1e-9)
  // 옆에 아무것도 없고 장 칸이 있으면 몸은 상자 오른쪽 끝에서 inset 안쪽에서 시작해 바깥으로 나온다
  const roomRight = box.x + W - WIDTH_HANDLE.inset + WIDTH_HANDLE.width / scale <= PAGE_WIDTH
  if (roomRight) expect(l.body.left).toBeCloseTo(W - WIDTH_HANDLE.inset)
  // ⠿가 상자 오른쪽이 아니면 #337 그대로 넓힌다
  if (roomRight && l.grip.side !== 'right') expect(l.hit).toEqual(WIDTH_HIT)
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

test('상자를 덮은 상자: 몸은 상자 아래 바깥으로 비켜 서서 누를 길이 남는다', () => {
  const next = { left: 200, top: 0, width: 300, height: 40 }
  const l = boxHandleLayout({ box: { x: 300, y: 1184, width: W, height: 40 }, scale: 1, page: PAGE, neighbors: [next] })
  expect(overlaps(bodyOf(l), rect(next))).toBe(false)
  expect(bodyOf(l).right).toBeCloseTo(W)
  expect(l.body.width).toBeCloseTo(WIDTH_HANDLE.width)
})

test('사방이 막히면(위아래로 큰 상자가 덮는다) 몸은 상자 오른쪽 끝에서 틈 안쪽에 남는다', () => {
  const next = { left: 200, top: -200, width: 300, height: 440 }
  const l = boxHandleLayout({ box: { x: 300, y: 1184, width: W, height: 40 }, scale: 1, page: PAGE, neighbors: [next] })
  expect(bodyOf(l).right).toBeCloseTo(W - NEIGHBOR_GAP)
  expect(l.body.width).toBeCloseTo(WIDTH_HANDLE.width)
})

/**
 * 겹침 표 ③(#360): 옆 상자(왼쪽·오른쪽, 화면 간격 gap)와 장 오른쪽 끝 — 보기 회전·배율마다
 * ⠿∩옆 상자 = ∅, 몸∩옆 상자 = ∅, 몸∩자기 글 = ∅, 몸∩⠿ = ∅, 장 안에서 누를 수 있는 몸 폭 ≥ 12(화면 px).
 * 몸·넓힌 영역은 옆 상자를 틈(NEIGHBOR_GAP)만큼 넓힌 칸으로 견준다. 장 끝에 닿은 상자는 오른쪽 옆 상자가 설 자리가 없어 왼쪽에만 둔다.
 */
const edgeCases = ([0, 90, 180, 270] as Rotation[]).flatMap((rotation) =>
  [0.5, 1, 2].flatMap((scale) => [0, 3, 10].flatMap((gap) => [false, true].map((pageEdge) => ({ rotation, scale, gap, pageEdge })))),
)
test.each(edgeCases)('보기 $rotation° · 배율 $scale · 옆 상자 간격 $gap · 장 끝 닿음 $pageEdge: 손잡이가 옆 상자·자기 글을 덮지 않고 장 안에서 눌린다', ({ rotation, scale, gap, pageEdge }) => {
  const x = pageEdge ? PAGE_WIDTH - W : (PAGE_WIDTH - W) / 2
  const box = { x, y: 1184, width: W, height: 40 }
  const left = { left: -300 - gap / scale, top: 0, width: 300, height: 40 }
  const right = { left: W + gap / scale, top: 0, width: 300, height: 40 }
  const neighbors = pageEdge ? [left] : [left, right]
  const l = boxHandleLayout({ box, scale, page: PAGE, view: { rotation, mirror: false }, neighbors })
  const pad = NEIGHBOR_GAP / scale
  const near = neighbors.map((o) => rect({ left: o.left - pad, top: o.top - pad, width: o.width + 2 * pad, height: o.height + 2 * pad }))
  const body = bodyOf(l)
  const grip = gripOf(l, scale)
  for (const n of neighbors) expect(overlaps(grip, rect(n))).toBe(false)
  for (const n of near) {
    expect(overlaps(body, n)).toBe(false)
    expect(overlaps(hitOf(l, scale), n)).toBe(false)
  }
  expect(overlaps(body, rect({ left: TEXT_INSET, top: 0, width: W - 2 * TEXT_INSET, height: box.height }))).toBe(false)
  expect(overlaps(body, grip)).toBe(false)
  const pressable = Math.min(body.right, PAGE_WIDTH - x) - Math.max(body.left, -x)
  expect(pressable * scale).toBeGreaterThanOrEqual(WIDTH_HANDLE.width - 1e-9)
  expect(l.body.width * scale).toBeCloseTo(WIDTH_HANDLE.width)
})

test('옆 상자가 맞붙어 ⠿의 모든 바깥 자리가 막히면 ⠿는 상자 안쪽에 선다', () => {
  const box = { x: 600, y: 1184, width: W, height: 40 }
  const around = [
    { left: -400, top: -400, width: 1200, height: 400 },
    { left: -400, top: 40, width: 1200, height: 400 },
    { left: -400, top: 0, width: 400, height: 40 },
    { left: W, top: 0, width: 400, height: 40 },
  ]
  const l = boxHandleLayout({ box, scale: 1, page: PAGE, neighbors: around })
  expect(l.grip.side).toBe('inside')
})

/**
 * 겹침 표 ④(#368): 줄마다 둔 상자 — 위·아래 상자가 세로로 ov만큼 겹치고(왼쪽에서 시작하거나 같은 왼쪽에서, 이 상자 오른쪽 끝 너머까지),
 * 오른쪽에 옆 상자가 붙기도 한다. 몸은 상자 오른쪽 가장자리 근처(왼쪽 끝 ≥ 상자 폭 − 몸 폭 − TEXT_INSET)에 서고 옆 상자를 덮지 않는다.
 * ⠿는 혼자일 때 자리가 옆 상자·몸에 막히지 않으면 그 자리 그대로다(같은 왼쪽에서 시작한 위·아래 상자는 왼쪽 자리를 막지 않는다).
 */
const rowCases = ([0, 90] as Rotation[]).flatMap((rotation) =>
  [0.5, 1].flatMap((scale) =>
    [0, 4, 8].flatMap((ov) => (['왼쪽에서', '같은 왼쪽'] as const).flatMap((start) => [false, true].map((side) => ({ rotation, scale, ov, start, side })))),
  ),
)
test.each(rowCases)('보기 $rotation° · 배율 $scale · 위아래 겹침 $ov · 위아래 상자 $start 시작 · 옆 상자 $side: 폭 손잡이 몸이 상자 오른쪽 가장자리 근처에 선다', ({ rotation, scale, ov, start, side }) => {
  const h = 40
  const box = { x: 300, y: 1184, width: W, height: h }
  const left = start === '왼쪽에서' ? -200 : 0
  const rowWidth = W + 100 - left
  const above = { left, top: -h + ov, width: rowWidth, height: h }
  const below = { left, top: h - ov, width: rowWidth, height: h }
  const next = { left: W, top: 0, width: 300, height: h }
  const neighbors = side ? [above, below, next] : [above, below]
  const view = { rotation, mirror: false }
  const l = boxHandleLayout({ box, scale, page: PAGE, view, neighbors })
  const body = bodyOf(l)
  const width = WIDTH_HANDLE.width / scale
  expect(body.left).toBeGreaterThanOrEqual(W - width - TEXT_INSET - 1e-9)
  // 사방이 막혀 마지막 자리로 가도 몸 오른쪽 끝은 상자 오른쪽 끝에서 틈 안쪽에 남는다(누를 길이 남는다)
  expect(body.right).toBeGreaterThanOrEqual(W - NEIGHBOR_GAP / scale - 1e-9)
  if (side) {
    const pad = NEIGHBOR_GAP / scale
    expect(overlaps(body, rect({ left: next.left - pad, top: next.top - pad, width: next.width + 2 * pad, height: next.height + 2 * pad }))).toBe(false)
  }
  const grip = gripOf(l, scale)
  expect(overlaps(grip, body)).toBe(false)
  // 위·아래 상자가 왼쪽에서 시작하면 바깥 자리가 모두 막혀 ⠿는 안쪽에 선다(막힐 때만 다른 자리)
  const alone = gripOf(boxHandleLayout({ box, scale, page: PAGE, view }), scale)
  if (!neighbors.some((n) => overlaps(alone, rect(n))) && !overlaps(alone, body)) expect(grip).toEqual(alone)
  if (start === '같은 왼쪽' && rotation === 0) expect(l.grip.side).toBe('left')
})

/**
 * 불변식(#376, 손잡이 결함 꼴 #337 → #342 → #349 → #360 → #368 → #376): 이웃 배치를 생성기로 만들어 화면이 재는 길(DOM offset → neighborRects)
 * 그대로 손잡이 자리를 정하고, 배치 전부에서 두 성질을 본다.
 * (가) ⠿·폭 손잡이 몸은 다른 상자 사각형과 겹치지 않는다 — 몸은 겹치지 않는 후보가 하나라도 있을 때, ⠿는 inside로 가도 늘(#384).
 * (나) ⠿는 바깥 자리(왼쪽·아래·위·오른쪽)가 모두 막혔을 때만 상자 안(inside)에 선다.
 * 배치: 줄 쌓기(위·아래 상자 세로 겹침 0·4·8, 같은 왼쪽·왼쪽에서·안쪽에서 시작, 상자와 같은 폭·오른쪽으로 더 긴 폭) × 옆 상자(없음·간격 0·3·10) × 장 왼쪽·가운데·장 오른쪽 끝·장 아래 끝
 * × 보기 0·90·180·270° × 배율 0.5·1·2. 길이는 화면 px. 배율 0.5에서는 상자(화면 18px)가 ⠿(화면 36px)보다 낮다(#384).
 */
/** note.css `.textbox { margin: -2px 0 0 -2px }`: 요소의 offset은 모델 x·y보다 이만큼 왼쪽·위다 */
const BOX_MARGIN = 2
type Model = { x: number; y: number; width: number; height: number }
const domOf = (b: Model): OffsetBox => ({ offsetLeft: b.x - BOX_MARGIN, offsetTop: b.y - BOX_MARGIN, offsetWidth: b.width, offsetHeight: b.height })

const RW = 240
const RH = 36
const placements = {
  '장 왼쪽': { x: 0, y: 1184 },
  가운데: { x: 600, y: 1184 },
  '장 오른쪽 끝': { x: PAGE_WIDTH - RW, y: 1184 },
  '장 아래 끝': { x: 600, y: PAGE_HEIGHT - 2 * RH },
} as const
const invariantCases = Object.keys(placements).flatMap((at) =>
  ([0, 90, 180, 270] as Rotation[]).flatMap((rotation) =>
    [0.5, 1, 2].flatMap((scale) =>
      [0, 4, 8].flatMap((ov) =>
        (['같은 왼쪽', '왼쪽에서', '안쪽에서'] as const).flatMap((start) =>
          (['같은 폭', '더 긴 폭'] as const).flatMap((row) =>
            [null, 0, 3, 10].map((side) => ({ at: at as keyof typeof placements, rotation, scale, ov, start, row, side })),
          ),
        ),
      ),
    ),
  ),
)

/** ⠿ 바깥 자리(장 px, 상자 기준): 장 칸이 있는 쪽만 */
function gripSpots(box: Model, scale: number, clearRight: number): R[] {
  const w = GRIP.width / scale
  const h = GRIP.height / scale
  const gap = 2 / scale
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))
  const dx = clamp(-gap, -box.x, PAGE_WIDTH - w - box.x)
  const dy = clamp(-gap, -box.y, PAGE_HEIGHT - h - box.y)
  const at = (x: number, y: number) => rect({ left: x, top: y, width: w, height: h })
  return [
    box.x * scale >= 36 ? at(-w, dy) : null,
    box.y + box.height + gap + h <= PAGE_HEIGHT ? at(dx, box.height + gap) : null,
    box.y - gap - h >= 0 ? at(dx, -gap - h) : null,
    box.x + box.width + clearRight + w <= PAGE_WIDTH ? at(box.width + clearRight, dy) : null,
  ].filter((r): r is R => r !== null)
}

/** 폭 손잡이 몸 후보(장 px, 상자 기준, boxHandleLayout ①~④) 가운데 장 안·자기 글 밖·옆 상자(틈만큼 넓힌 칸) 밖인 것 */
function freeBodySpots(box: Model, scale: number, near: R[]): R[] {
  const width = WIDTH_HANDLE.width / scale
  const height = WIDTH_HANDLE.height / scale
  const pad = NEIGHBOR_GAP / scale
  const mid = Math.min(Math.max(box.height / 2 - height / 2, -box.y), PAGE_HEIGHT - box.y - height)
  const want = box.width - WIDTH_HANDLE.inset
  const pageRight = PAGE_WIDTH - box.x
  const nearRight = box.width - TEXT_INSET
  const limit = near
    .filter((o) => o.top < mid + height && o.bottom > mid && o.right > want && o.left >= nearRight - 1e-9)
    .reduce((m, o) => Math.min(m, o.left), Math.min(want + width, pageRight))
  const at = (right: number, top: number) => rect({ left: right - width, top, width, height })
  const own = rect({ left: TEXT_INSET, top: 0, width: Math.max(0, box.width - 2 * TEXT_INSET), height: box.height })
  const inPage = (r: R) => r.left >= -box.x - 1e-9 && r.top >= -box.y - 1e-9 && r.right <= pageRight + 1e-9 && r.bottom <= PAGE_HEIGHT - box.y + 1e-9
  return [at(want + width, mid), at(limit, mid), at(box.width, box.height + pad), at(box.width, -pad - height)].filter(
    (r) => r.left >= nearRight - width - 1e-9 && inPage(r) && !overlaps(r, own) && !near.some((n) => overlaps(r, n)),
  )
}

test.each(invariantCases)(
  '$at · 보기 $rotation° · 배율 $scale · 위아래 겹침 $ov · 위아래 $start $row · 옆 상자 $side: ⠿·몸이 다른 상자를 덮지 않고 빈 바깥이 있으면 안으로 가지 않는다',
  ({ at, rotation, scale, ov, start, row, side }) => {
    const { x, y } = placements[at]
    const box = { x, y, width: RW, height: RH }
    const shift = { '같은 왼쪽': 0, 왼쪽에서: -40 / scale, 안쪽에서: 40 / scale }[start]
    const rowX = Math.max(0, x + shift)
    const rowWidth = Math.min(PAGE_WIDTH - rowX, RW + (row === '더 긴 폭' ? 80 / scale : 0))
    const others: Model[] = [
      { x: rowX, y: y - RH + ov / scale, width: rowWidth, height: RH },
      { x: rowX, y: y + RH - ov / scale, width: rowWidth, height: RH },
    ]
    if (side !== null && x + RW + side / scale + 60 <= PAGE_WIDTH) others.push({ x: x + RW + side / scale, y, width: 60, height: RH })
    // 화면이 재는 길 그대로: 요소 offset → 모델 좌표 → 상자 기준
    const measured = neighborRects(domOf(box), { x, y }, others.map(domOf)).map((r) => ({ ...r, left: r.left - x, top: r.top - y }))
    const l = boxHandleLayout({ box, scale, page: PAGE, view: { rotation, mirror: false }, neighbors: measured })
    // 참값: 모델 사각형(상자 기준)
    const truth = others.map((o) => rect({ left: o.x - x, top: o.y - y, width: o.width, height: o.height }))
    const body = bodyOf(l)
    const grip = gripOf(l, scale)
    const clear = (r: R) => !truth.some((n) => overlaps(r, n))
    const freeOutside = gripSpots(box, scale, l.clearRight).filter((r) => clear(r) && !overlaps(r, body))
    // (나)
    if (freeOutside.length > 0) expect(l.grip.side).not.toBe('inside')
    // (가) ⠿는 바깥이 다 막혀 상자 안으로 가도 남의 상자를 덮지 않는다(#384: 배율 0.5에서 ⠿가 상자보다 높아 아래 상자로 넘쳤다)
    expect(clear(grip)).toBe(true)
    const pad = NEIGHBOR_GAP / scale
    const near = truth.map((n) => ({ left: n.left - pad, top: n.top - pad, right: n.right + pad, bottom: n.bottom + pad }))
    if (freeBodySpots(box, scale, near).length > 0) expect(clear(body)).toBe(true)
    expect(overlaps(grip, body)).toBe(false)
  },
)

test('#384: 배율 50%에서 바깥이 다 막혀 ⠿가 안으로 가면 상자 높이에 맞춰 줄어 위·아래 상자를 덮지 않는다', () => {
  const scale = 0.5
  const box = { x: 600, y: 1184, width: W, height: 36 }
  // 위·아래 줄 상자는 화면 40px 왼쪽에서 시작해 이 상자보다 오른쪽으로 길고, 오른쪽 곁에 옆 상자가 붙는다
  const row = { left: -80, width: W + 160, height: 36 }
  const neighbors = [
    { ...row, top: -36 },
    { ...row, top: 36 },
    { left: W + 8, top: 0, width: 120, height: 36 },
  ]
  const l = boxHandleLayout({ box, scale, page: PAGE, neighbors })
  expect(l.grip.side).toBe('inside')
  expect(l.grip.height).toBeCloseTo(box.height * scale)
  const grip = gripOf(l, scale)
  for (const n of neighbors) expect(overlaps(grip, rect(n))).toBe(false)
  // 막히지 않으면 제 크기
  expect(boxHandleLayout({ box, scale, page: PAGE }).grip.height).toBe(GRIP.height)
})
