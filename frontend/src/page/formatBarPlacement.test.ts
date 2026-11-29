import { describe, expect, test } from 'vitest'
import { PAGE_HEIGHT, PAGE_WIDTH } from './geometry'
import { GRIP, hiddenGripSides, insideArea, pageRectOnScreen, placeFormatBar, placeGrip, shiftIntoBounds, sortCovers, verticalBounds, type Covers, type Rect } from './formatBarPlacement'
import { displayToPage, pageToDisplay, viewBox, type Rotation, type ViewTransform } from './viewTransform'

// 화면 폭 · 배율 · 상자 x(장 좌표)에서 상자 왼쪽에 맞춰 둔 막대를 밀어 보이는 범위에 넣는다(#294).
// 지면은 화면 가운데(좌우 여백 12px), 배율이 커서 지면이 화면보다 넓으면 왼쪽 끝에서 시작한다.
const CASES = [1280, 640, 412, 390, 375].flatMap((screen) =>
  [0.23, 0.3, 0.5, 0.92].flatMap((scale) => [0, 100, 640, 1000, 1400].map((x) => ({ screen, scale, x }))),
)

describe('shiftIntoBounds', () => {
  test.each(CASES)('화면 $screen · 배율 $scale · 상자 x $x', ({ screen, scale, x }) => {
    const frameLeft = Math.max(12, (screen - PAGE_WIDTH * scale) / 2)
    const bounds = { left: frameLeft + 8, right: Math.min(screen - 12, frameLeft + PAGE_WIDTH * scale) - 8 }
    const width = screen <= 720 ? 260 : 480
    // 상자가 화면 밖이면 막대를 열 수 없다
    const left = frameLeft + x * scale
    if (left >= bounds.right || width > bounds.right - bounds.left) return
    const dx = shiftIntoBounds({ left, right: left + width }, bounds)
    expect(left + dx).toBeGreaterThanOrEqual(bounds.left)
    expect(left + width + dx).toBeLessThanOrEqual(bounds.right)
    // 들어가는 자리면 옮기지 않는다
    if (left >= bounds.left && left + width <= bounds.right) expect(dx).toBe(0)
  })

  test.each([
    { name: '오른쪽으로 넘치면 넘친 만큼 왼쪽으로', rect: { left: 300, right: 560 }, dx: -178 },
    { name: '왼쪽으로 넘치면 넘친 만큼 오른쪽으로', rect: { left: -148, right: 112 }, dx: 156 },
    { name: '범위보다 넓으면 왼쪽 끝을 맞춘다(오른쪽 넘침)', rect: { left: 100, right: 700 }, dx: -92 },
  ])('$name', ({ rect, dx }) => {
    expect(shiftIntoBounds(rect, { left: 8, right: 382 })).toBe(dx)
  })
})

// 세로 칸(#299): 화면 − 머리글 − 바닥 칩·보기 칸·위/아래 도구 막대. 막대와 가로로 겹치는 가림만 깎는다.
const rect = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom })
// 폰 가로 844×390: 머리글 0..121, 지면 보이는 칸(창 안쪽 8px) 왼쪽 161 · 위 145, 바닥 왼쪽 칩 16..400·보기 칸 410..828(280..374)
const PHONE_LAND = {
  bounds: rect(161, 145, 816, 382),
  covers: { top: [rect(0, 0, 844, 121)], bottom: [rect(16, 330, 400, 374), rect(410, 280, 828, 330)] },
}
// 위에 붙인 도구 막대(121..177)와 그 아래 지면
const DOCK_TOP = {
  bounds: rect(28, 193, 816, 382),
  covers: { top: [rect(0, 0, 844, 121), rect(20, 129, 824, 177)], bottom: PHONE_LAND.covers.bottom },
}

describe('verticalBounds', () => {
  test.each([
    { name: '머리글·보기 칸과 겹치는 오른쪽', bar: { left: 420, right: 800 }, ...PHONE_LAND, want: { left: 145, right: 272 } },
    { name: '왼쪽 칩과만 겹친다', bar: { left: 161, right: 390 }, ...PHONE_LAND, want: { left: 145, right: 322 } },
    { name: '칩·보기 칸 모두와 겹치면 높은 쪽', bar: { left: 161, right: 583 }, ...PHONE_LAND, want: { left: 145, right: 272 } },
    { name: '위 도구 막대 아래부터', bar: { left: 420, right: 800 }, ...DOCK_TOP, want: { left: 193, right: 272 } },
    { name: '가림이 없으면 바깥 범위', bar: { left: 100, right: 200 }, bounds: rect(0, 50, 400, 600), covers: { top: [], bottom: [] }, want: { left: 50, right: 600 } },
    { name: '가로로 비켜선 가림은 깎지 않는다', bar: { left: 100, right: 200 }, bounds: rect(0, 50, 400, 600), covers: { top: [rect(300, 0, 400, 300)], bottom: [rect(0, 500, 99, 600)] }, want: { left: 50, right: 600 } },
  ])('$name', ({ bar, bounds, covers, want }) => {
    expect(verticalBounds(bar, bounds, covers)).toEqual(want)
  })
})

describe('placeFormatBar', () => {
  // 서식 막대: 넓은 화면 422×46, 돌려도 화면에 바로 선다
  const BAR = { width: 422, height: 46 }
  const SETUPS = [
    { name: '폰 가로', ...PHONE_LAND },
    { name: '폰 가로·위 도구 막대', ...DOCK_TOP },
  ]
  // 보이는 칸의 여러 자리의 상자(돌린 보기면 상자가 세로로 길다)
  const BOXES = [rect(170, 150, 470, 200), rect(400, 200, 700, 240), rect(600, 150, 640, 500), rect(170, 260, 300, 300), rect(170, 100, 600, 160)]
  const cases = SETUPS.flatMap((s) => BOXES.map((box) => ({ ...s, box })))

  test.each(cases)('$name · 상자 $box.left,$box.top: 막대가 보이는 칸 안, 가림과 겹치지 않는다', ({ bounds, covers, box }) => {
    const p = placeFormatBar(box, BAR, bounds, covers)
    const bar = rect(p.left, p.top, p.left + BAR.width, p.top + BAR.height)
    expect(bar.left).toBeGreaterThanOrEqual(bounds.left)
    expect(bar.right).toBeLessThanOrEqual(bounds.right)
    expect(bar.top).toBeGreaterThanOrEqual(bounds.top)
    expect(bar.bottom).toBeLessThanOrEqual(bounds.bottom)
    for (const c of [...covers.top, ...covers.bottom]) {
      const overlaps = c.left < bar.right && bar.left < c.right && c.top < bar.bottom && bar.top < c.bottom
      expect(overlaps).toBe(false)
    }
  })

  test('상자 위에 칸이 있으면 상자 왼쪽 위에 둔다', () => {
    expect(placeFormatBar(rect(200, 300, 500, 340), BAR, rect(8, 8, 1272, 792), { top: [], bottom: [] })).toEqual({ left: 198, top: 248, below: false })
  })

  test('상자 위 칸이 막대보다 좁으면 상자 아래에 둔다', () => {
    expect(placeFormatBar(rect(200, 60, 500, 100), BAR, rect(8, 8, 1272, 792), { top: [rect(0, 0, 1280, 30)], bottom: [] })).toEqual({ left: 198, top: 106, below: true })
  })

  test('막대가 보이는 칸보다 넓으면 왼쪽 끝, 높으면 위 끝을 맞춘다', () => {
    const p = placeFormatBar(rect(100, 200, 300, 240), { width: 600, height: 300 }, rect(20, 150, 400, 380), { top: [], bottom: [] })
    expect(p.left).toBe(20)
    expect(p.top).toBe(150)
  })

  test('보이는 칸보다 높은 막대도 위쪽 가림 아래에서 시작한다', () => {
    const p = placeFormatBar(rect(420, 200, 700, 240), { width: 300, height: 200 }, PHONE_LAND.bounds, PHONE_LAND.covers)
    expect(p.top).toBe(145)
  })
})

describe('placeFormatBar 손잡이', () => {
  const BAR = { width: 422, height: 46 }
  const WIDE = rect(8, 8, 836, 382)

  test('손잡이가 상자 위에 있으면(180° 보기) 손잡이 위에 둔다', () => {
    const p = placeFormatBar(rect(100, 250, 300, 290), BAR, WIDE, { top: [], bottom: [] }, rect(250, 220, 280, 248))
    expect(p.top + BAR.height).toBeLessThanOrEqual(220)
  })

  test('칸이 좁아 막대가 손잡이에 걸리면 손잡이 오른쪽으로 비켜선다', () => {
    // 위 도구 막대 아래~보기 칸 위 사이가 막대 높이만큼뿐인 폰 가로
    const grip = rect(262, 213, 292, 230)
    const p = placeFormatBar(rect(75, 232, 300, 262), BAR, rect(28, 145, 816, 382), { top: [rect(0, 0, 844, 203)], bottom: [rect(410, 280, 828, 330), rect(16, 330, 400, 374)] }, grip)
    expect(p.left).toBeGreaterThanOrEqual(grip.right)
  })
})

// #306 전이표: 상자 자리(장 네 귀퉁이·네 변·가운데) × 배율 × 보기 회전 → 손잡이는 장 안, 막대는 장의 보이는 칸 안, 둘은 겹치지 않는다.
describe('placeGrip · placeFormatBar 전이표', () => {
  const PAGE = { width: PAGE_WIDTH, height: PAGE_HEIGHT }
  const BOX = { width: 400, height: 64 }
  const BAR = { width: 422, height: 46 }
  const WINDOW = { width: 1280, height: 800 }
  const XS = { 왼쪽: 0, 가운데: (PAGE_WIDTH - BOX.width) / 2, 오른쪽: PAGE_WIDTH - BOX.width }
  const YS = { 위: 0, 가운데: 1184, 아래: PAGE_HEIGHT - BOX.height }
  const cases = Object.entries(YS).flatMap(([yn, y]) =>
    Object.entries(XS).flatMap(([xn, x]) =>
      [0.35, 1, 2].flatMap((scale) => ([0, 90] as const).map((rotation) => ({ at: `${yn}${xn}`, x, y, scale, rotation }))),
    ),
  )

  /** 장 좌표 사각형 → 화면 사각형(지면 왼쪽 위가 화면 0,0) */
  const toScreen = (view: ViewTransform, r: { x: number; y: number; width: number; height: number }, scale: number): Rect => {
    const pts = [
      [r.x, r.y],
      [r.x + r.width, r.y],
      [r.x, r.y + r.height],
      [r.x + r.width, r.y + r.height],
    ].map(([x, y]) => pageToDisplay(view, { x, y }, scale))
    const xs = pts.map((p) => p.x)
    const ys = pts.map((p) => p.y)
    return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
  }

  test.each(cases)('$at · 배율 $scale · 보기 $rotation°', ({ x, y, scale, rotation }) => {
    const view: ViewTransform = { rotation, mirror: false }
    const box = { x, y, ...BOX }
    const g = placeGrip(box, scale, PAGE)
    const grip = { x: x + g.x, y: y + g.y, width: GRIP.width / scale, height: GRIP.height / scale }
    // 손잡이는 장 안
    expect(grip.x).toBeGreaterThanOrEqual(0)
    expect(grip.y).toBeGreaterThanOrEqual(0)
    expect(grip.x + grip.width).toBeLessThanOrEqual(PAGE_WIDTH + 1e-9)
    expect(grip.y + grip.height).toBeLessThanOrEqual(PAGE_HEIGHT + 1e-9)

    // 지면을 상자 쪽으로 스크롤한 창: 보이는 칸 = 창 ∩ 지면(안쪽 8px)
    const shown = viewBox(view, PAGE_WIDTH * scale, PAGE_HEIGHT * scale)
    const boxRect = toScreen(view, box, scale)
    const gripRect = toScreen(view, grip, scale)
    const span = (c: number, size: number, total: number) => Math.min(Math.max(0, c - size / 2), Math.max(0, total - size))
    const winLeft = span((boxRect.left + boxRect.right) / 2, WINDOW.width, shown.width)
    const winTop = span((boxRect.top + boxRect.bottom) / 2, WINDOW.height, shown.height)
    const bounds = rect(winLeft + 8, winTop + 8, Math.min(shown.width, winLeft + WINDOW.width) - 8, Math.min(shown.height, winTop + WINDOW.height) - 8)
    const p = placeFormatBar(boxRect, BAR, bounds, { top: [], bottom: [] }, gripRect)
    const bar = rect(p.left, p.top, p.left + BAR.width, p.top + BAR.height)
    // 막대는 지면의 보이는 칸 안
    // (화면 px 소수 오차는 넘김)
    expect(bar.left).toBeGreaterThanOrEqual(bounds.left - 1e-6)
    expect(bar.right).toBeLessThanOrEqual(bounds.right + 1e-6)
    expect(bar.top).toBeGreaterThanOrEqual(bounds.top - 1e-6)
    expect(bar.bottom).toBeLessThanOrEqual(bounds.bottom + 1e-6)
    // 막대와 손잡이가 겹치지 않는다
    expect(bar.left < gripRect.right && gripRect.left < bar.right && bar.top < gripRect.bottom && gripRect.top < bar.bottom).toBe(false)
  })

  test.each([
    { name: '왼쪽에 칸이 있으면 상자 왼쪽', box: { x: 400, y: 640, ...BOX }, side: 'left' },
    { name: '왼쪽 끝이면 상자 아래', box: { x: 0, y: 640, ...BOX }, side: 'under' },
    { name: '왼쪽 아래 구석이면 상자 위', box: { x: 0, y: PAGE_HEIGHT - 64, ...BOX }, side: 'above' },
    { name: '왼쪽 끝 장 높이만 한 상자면 오른쪽', box: { x: 0, y: 0, width: 400, height: PAGE_HEIGHT }, side: 'right' },
    { name: '장 전체를 덮은 상자면 상자 안', box: { x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT }, side: 'inside' },
  ])('$name', ({ box, side }) => {
    expect(placeGrip(box, 1, PAGE).side).toBe(side)
  })
})

// 전이표(#308): 화면 × 도구 막대 자리 × 보기 회전 × 상자 자리 → 도구 막대·서식 막대·손잡이가 보이는 칸 안에 있고 서로·보기 칸을 가리지 않는다.
// 바탕(머리글·도구 막대·칩·보기 칸·지면 칸·장)은 e2e(터치, 배율 1)에서 잰 값이다. 720px 이하는 도구 막대가 늘 위다.
// #319: dock은 붙임 저장값이다. 720px 이하는 저장값과 상관없이 막대가 위에 놓여, 저장값 넷이 모두 같은 바탕이다(저장값 ≠ 실제 자리).
type Chrome = { win: [number, number]; header: Rect; toolbar: Rect; chips: Rect; view: Rect; viewport: Rect; frame: Rect; dock: 'top' | 'bottom' | 'left' | 'right' }
const R = (a: number[]): Rect => rect(a[0], a[1], a[2], a[3])
const chrome = (win: [number, number], dock: Chrome['dock'], m: Record<'header' | 'toolbar' | 'chips' | 'view' | 'viewport' | 'frame', number[]>): Chrome => ({
  win,
  dock,
  header: R(m.header),
  toolbar: R(m.toolbar),
  chips: R(m.chips),
  view: R(m.view),
  viewport: R(m.viewport),
  frame: R(m.frame),
})
const PHONE = (win: [number, number], m: Parameters<typeof chrome>[2]) => (['top', 'bottom', 'left', 'right'] as const).map((dock) => chrome(win, dock, m))
const SCREENS: Chrome[] = [
  ...PHONE([390, 844], { header: [0, 0, 390, 88], toolbar: [12, 100, 378, 154], chips: [12, 800, 189, 832], view: [12, 686, 378, 792], viewport: [12, 170, 378, 844], frame: [12, 170, 378, 719] }),
  ...PHONE([667, 375], { header: [0, 0, 667, 50], toolbar: [12, 62, 655, 116], chips: [12, 331, 189, 363], view: [241, 313, 655, 363], viewport: [12, 132, 655, 375], frame: [12, 132, 655, 1097] }),
  ...PHONE([640, 400], { header: [0, 0, 640, 50], toolbar: [12, 62, 628, 116], chips: [12, 356, 162, 388], view: [214, 338, 628, 388], viewport: [12, 132, 628, 400], frame: [12, 132, 628, 1056] }),
  chrome([844, 390], 'bottom', { header: [0, 0, 844, 50], toolbar: [67, 250, 777, 316], chips: [16, 340, 246, 374], view: [410, 324, 828, 374], viewport: [20, 66, 824, 234], frame: [20, 66, 824, 1272] }),
  chrome([844, 390], 'top', { header: [0, 0, 844, 50], toolbar: [67, 66, 777, 132], chips: [16, 340, 217, 374], view: [410, 324, 828, 374], viewport: [20, 148, 824, 390], frame: [20, 148, 824, 1354] }),
  chrome([844, 390], 'left', { header: [0, 0, 844, 50], toolbar: [20, 66, 137, 312], chips: [16, 340, 246, 374], view: [410, 324, 828, 374], viewport: [153, 66, 824, 390], frame: [153, 66, 824, 1073] }),
  chrome([844, 390], 'right', { header: [0, 0, 844, 50], toolbar: [707, 66, 824, 312], chips: [16, 340, 246, 374], view: [410, 324, 828, 374], viewport: [20, 66, 691, 390], frame: [20, 66, 691, 1073] }),
  chrome([1280, 800], 'bottom', { header: [0, 0, 1280, 121], toolbar: [285, 660, 995, 726], chips: [16, 748, 479, 784], view: [846, 734, 1264, 784], viewport: [20, 137, 1260, 644], frame: [20, 137, 1260, 1997] }),
  chrome([1280, 800], 'top', { header: [0, 0, 1280, 121], toolbar: [285, 137, 995, 203], chips: [16, 748, 479, 784], view: [846, 734, 1264, 784], viewport: [20, 219, 1260, 800], frame: [20, 219, 1260, 2079] }),
  chrome([1280, 800], 'left', { header: [0, 0, 1280, 121], toolbar: [20, 137, 137, 493], chips: [16, 748, 479, 784], view: [846, 734, 1264, 784], viewport: [153, 137, 1260, 800], frame: [153, 137, 1260, 1798] }),
  chrome([1280, 800], 'right', { header: [0, 0, 1280, 121], toolbar: [1143, 137, 1260, 493], chips: [16, 748, 479, 784], view: [846, 734, 1264, 784], viewport: [20, 137, 1127, 800], frame: [20, 137, 1127, 1798] }),
]
// 고치기 전(staging 54eaed9) 844×390 아래 도구 막대: 보기 칸이 칩 위 줄로 올라가 도구 막대(271..337)를 덮었다
const BEFORE_844_BOTTOM = chrome([844, 390], 'bottom', { header: [0, 0, 844, 121], toolbar: [67, 271, 777, 337], chips: [16, 340, 400, 374], view: [410, 280, 828, 330], viewport: [20, 137, 824, 234], frame: [20, 137, 824, 1343] })

const overlaps = (a: Rect, b: Rect) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
const within = (a: Rect, b: Rect) => a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5
const name = (c: Chrome) => `${c.win[0]}×${c.win[1]} ${c.win[0] > 720 ? c.dock : `저장 ${c.dock} → 위(휴대폰)`}`
const chromeProblems = (c: Chrome) => {
  const screen = rect(0, 0, c.win[0], c.win[1])
  const problems: string[] = []
  if (!within(c.toolbar, screen)) problems.push('도구 막대가 화면 밖')
  for (const [n, r] of [['보기 칸', c.view], ['칩', c.chips], ['머리글', c.header]] as const) if (overlaps(c.toolbar, r)) problems.push(`도구 막대가 ${n}과 겹침`)
  if (overlaps(c.chips, c.view)) problems.push('칩과 보기 칸이 겹침')
  return problems
}
/** 화면(floatingCovers)과 같이 사각형 자리로 가른 가림 */
const covers = (c: Chrome): Covers => sortCovers({ width: c.win[0], height: c.win[1] }, [c.header, c.toolbar, c.chips, c.view])
/** 고치기 전(staging 1bda311) floatingCovers: 붙임 저장값(data-dock 속성)으로 위·아래를 골랐다 */
const attributeCovers = (c: Chrome): Covers => ({
  top: [c.header, ...(c.dock === 'top' ? [c.toolbar] : [])],
  bottom: [c.chips, c.view, ...(c.dock === 'bottom' ? [c.toolbar] : [])],
})

describe('전이표: 바탕(#308)', () => {
  test.each(SCREENS.map((c) => ({ c, n: name(c) })))('$n: 도구 막대가 화면 안이고 보기 칸·칩·머리글과 겹치지 않는다', ({ c }) => {
    expect(chromeProblems(c)).toEqual([])
  })
  test('고치기 전 844×390 아래 도구 막대는 보기 칸에 가렸다', () => {
    expect(chromeProblems(BEFORE_844_BOTTOM)).toContain('도구 막대가 보기 칸과 겹침')
  })
})

const ROTATIONS = [0, 90, 180, 270] as const
const PAGE_SIZE = { width: PAGE_WIDTH, height: PAGE_HEIGHT }
const SPOTS = [
  ['왼쪽 위', 0, 0],
  ['오른쪽 위', 1, 0],
  ['가운데', 0.5, 0.5],
  ['왼쪽 아래', 0, 1],
  ['오른쪽 아래', 1, 1],
] as const

/** 한 경우: 장을 지면 칸 맨 위로 올린 채(스크롤 0) 보이는 칸의 자리에 상자를 두고, 손잡이·서식 막대를 고른 뒤 막대가 지면을 옮기면 같이 옮긴다 */
function layout(c: Chrome, rotation: Rotation, fx: number, fy: number, coversOf: (c: Chrome) => Covers = covers) {
  const view: ViewTransform = { rotation, mirror: false }
  const vb = viewBox(view, PAGE_WIDTH, PAGE_HEIGHT)
  const scale = (c.frame.right - c.frame.left) / vb.width
  const frame = { left: c.frame.left, top: c.frame.top }
  const bounds = rect(Math.max(8, c.viewport.left + 8), Math.max(8, c.viewport.top + 8), Math.min(c.win[0] - 8, c.viewport.right - 8), Math.min(c.win[1] - 8, c.viewport.bottom - 8))
  const cov = coversOf(c)
  const v = verticalBounds({ left: bounds.left, right: bounds.right }, bounds, cov, 0)
  // 화면에서 보이는 장 칸(가장자리 손잡이 칸 40px은 남긴다)
  const area = rect(Math.max(bounds.left, c.frame.left) + 40, Math.max(v.left, c.frame.top) + 40, Math.min(bounds.right, c.frame.right) - 40, Math.min(v.right, c.frame.bottom) - 40)
  // 화면에서 가로 180 × 세로 20 크기로 보이는 글 상자(돌린 보기에서는 장 좌표의 가로·세로가 바뀐다)
  const sw = Math.min(180, area.right - area.left)
  const sh = 20
  const sx = area.left + (area.right - area.left - sw) * fx
  const sy = area.top + (area.bottom - area.top - sh) * fy
  const corners = [
    displayToPage(view, sx - frame.left, sy - frame.top, scale),
    displayToPage(view, sx + sw - frame.left, sy + sh - frame.top, scale),
  ]
  const box = {
    x: Math.min(corners[0].x, corners[1].x),
    y: Math.min(corners[0].y, corners[1].y),
    width: Math.abs(corners[0].x - corners[1].x),
    height: Math.abs(corners[0].y - corners[1].y),
  }
  const gripArea = { frame, bounds: rect(c.viewport.left, c.viewport.top, c.viewport.right, c.viewport.bottom), covers: cov }
  const hidden = hiddenGripSides(box, scale, PAGE_SIZE, view, gripArea)
  const g = placeGrip(box, scale, PAGE_SIZE, view, hidden)
  const boxRect = pageRectOnScreen(view, box, scale, frame)
  const gripRect = pageRectOnScreen(view, { x: box.x + g.x, y: box.y + g.y, width: GRIP.width / scale, height: GRIP.height / scale }, scale, frame)
  const bar = c.win[0] <= 720 ? { width: 260, height: 88 } : { width: 422, height: 46 }
  const room = { down: 0, up: Math.max(0, c.frame.bottom - c.viewport.bottom) }
  const p = placeFormatBar(boxRect, bar, bounds, cov, gripRect, room)
  const s = p.scroll ?? 0
  const move = (r: Rect) => rect(r.left, r.top + s, r.right, r.bottom + s)
  return {
    side: g.side,
    box: move(boxRect),
    grip: move(gripRect),
    bar: rect(p.left, p.top, p.left + bar.width, p.top + bar.height),
    gripArea: { bounds: gripArea.bounds, covers: cov },
    barArea: { bounds, covers: cov },
    toolbar: c.toolbar,
    view: c.view,
  }
}

const TABLE = SCREENS.flatMap((c) => ROTATIONS.flatMap((rotation) => SPOTS.map(([spot, fx, fy]) => ({ c, rotation, spot, fx, fy, n: `${name(c)} · ${rotation}° · ${spot}` }))))

function problemsOf(c: Chrome, rotation: Rotation, fx: number, fy: number, coversOf?: (c: Chrome) => Covers) {
  const l = layout(c, rotation, fx, fy, coversOf)
  // 서식 막대·손잡이를 놓을 때 쓴 가림이 틀렸어도 판정은 화면의 실제 자리로 한다
  const truth = { ...l.barArea, covers: covers(c) }
  const problems: string[] = []
  if (!insideArea(l.grip, { ...l.gripArea, covers: truth.covers })) problems.push(`손잡이(${l.side})가 보이는 칸 밖`)
  if (!insideArea(l.bar, truth)) problems.push('서식 막대가 보이는 칸 밖')
  if (overlaps(l.bar, l.grip)) problems.push('서식 막대가 손잡이를 가림')
  if (overlaps(l.bar, l.box)) problems.push('서식 막대가 글을 가림')
  for (const [n, r] of [['도구 막대', l.toolbar], ['보기 칸', l.view]] as const) {
    if (overlaps(l.bar, r)) problems.push(`서식 막대가 ${n}과 겹침`)
    if (overlaps(l.grip, r)) problems.push(`손잡이가 ${n}과 겹침`)
  }
  return problems
}

describe('전이표: 손잡이·서식 막대(#308)', () => {
  test.each(TABLE)('$n', ({ c, rotation, fx, fy }) => {
    expect(problemsOf(c, rotation, fx, fy)).toEqual([])
  })
  // #319: 붙임 저장값 「아래」로 남은 휴대폰 세로(가로에서 아래에 붙인 뒤 돌림)에서 고치기 전에는 위에 놓인 막대를 바닥 가림으로 셌다
  test('고치기 전 390×844 저장 bottom: 서식 막대가 손잡이를 덮거나 보이는 칸 밖에 놓였다', () => {
    const c = SCREENS.find((s) => s.win[0] === 390 && s.dock === 'bottom')!
    const broken = ROTATIONS.flatMap((rotation) => SPOTS.flatMap(([, fx, fy]) => problemsOf(c, rotation, fx, fy, attributeCovers)))
    expect(broken.length).toBeGreaterThan(0)
  })
})

// #319 sortCovers 표: 붙임 저장값 넷 × 화면 다섯 → 떠 있는 것은 실제 자리(사각형)로 위·아래·옆에 든다. 720px 이하는 저장값과 상관없이 막대가 위다.
const PLACES: { win: [number, number]; header: number[]; chips: number[]; view: number[]; toolbar: Record<Chrome['dock'], number[]> }[] = [
  { win: [390, 844], header: [0, 0, 390, 88], chips: [12, 800, 189, 832], view: [12, 686, 378, 792], toolbar: { top: [12, 100, 378, 154], bottom: [12, 100, 378, 154], left: [12, 100, 378, 154], right: [12, 100, 378, 154] } },
  { win: [667, 375], header: [0, 0, 667, 50], chips: [12, 331, 189, 363], view: [241, 313, 655, 363], toolbar: { top: [12, 62, 655, 116], bottom: [12, 62, 655, 116], left: [12, 62, 655, 116], right: [12, 62, 655, 116] } },
  { win: [640, 400], header: [0, 0, 640, 50], chips: [12, 356, 162, 388], view: [214, 338, 628, 388], toolbar: { top: [12, 62, 628, 116], bottom: [12, 62, 628, 116], left: [12, 62, 628, 116], right: [12, 62, 628, 116] } },
  { win: [844, 390], header: [0, 0, 844, 50], chips: [16, 340, 246, 374], view: [410, 324, 828, 374], toolbar: { top: [67, 66, 777, 132], bottom: [67, 250, 777, 316], left: [20, 66, 137, 312], right: [707, 66, 824, 312] } },
  { win: [1280, 800], header: [0, 0, 1280, 121], chips: [16, 748, 479, 784], view: [846, 734, 1264, 784], toolbar: { top: [285, 137, 995, 203], bottom: [285, 660, 995, 726], left: [20, 137, 137, 493], right: [1143, 137, 1260, 493] } },
]
const SORT_TABLE = PLACES.flatMap((p) =>
  (['top', 'bottom', 'left', 'right'] as const).map((dock) => {
    const actual = p.win[0] <= 720 ? 'top' : dock
    return { p, dock, want: actual === 'left' || actual === 'right' ? 'side' : actual, n: `${p.win[0]}×${p.win[1]} 저장 ${dock} → 실제 ${actual}` }
  }),
)

describe('sortCovers(#319)', () => {
  test.each(SORT_TABLE)('$n', ({ p, dock, want }) => {
    const toolbar = R(p.toolbar[dock])
    const header = R(p.header)
    const chips = R(p.chips)
    const view = R(p.view)
    const got = sortCovers({ width: p.win[0], height: p.win[1] }, [header, toolbar, chips, view])
    expect(got).toEqual({
      top: want === 'top' ? [header, toolbar] : [header],
      bottom: want === 'bottom' ? [toolbar, chips, view] : [chips, view],
      side: want === 'side' ? [toolbar] : [],
    })
  })
  test('크기 없는 것(숨긴 요소)은 어디에도 넣지 않는다', () => {
    expect(sortCovers({ width: 390, height: 844 }, [rect(0, 0, 0, 0), rect(10, 800, 10, 830)])).toEqual({ top: [], bottom: [], side: [] })
  })
})
