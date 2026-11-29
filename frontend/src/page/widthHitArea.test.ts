import { expect, test } from 'vitest'
import { WIDTH_HANDLE, WIDTH_HIT, widthHitArea, type HitArea } from './boxHandles'
import { GRIP, placeGrip } from './formatBarPlacement'
import { PAGE_HEIGHT, PAGE_WIDTH } from './geometry'
import type { Rotation } from './viewTransform'

const PAGE = { width: PAGE_WIDTH, height: PAGE_HEIGHT }
const BOX = { width: 400, height: 40 }

/** 손잡이 기준 화면 px 사각형 → 장 px(상자 기준) */
function toPage(r: HitArea, box: { width: number; height: number }, scale: number) {
  const left = box.width - WIDTH_HANDLE.inset + r.left / scale
  const top = box.height / 2 + (r.top - WIDTH_HANDLE.height / 2) / scale
  return { left, top, right: left + r.width / scale, bottom: top + r.height / scale }
}

const overlaps = (a: { left: number; top: number; right: number; bottom: number }, b: typeof a) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1e-9 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1e-9

const XS = { '장 왼쪽 끝': 0, 가운데: (PAGE_WIDTH - BOX.width) / 2, '장 오른쪽 끝': PAGE_WIDTH - BOX.width }
const YS = { '장 위 끝': 0, 가운데: 1184, '장 아래 끝': PAGE_HEIGHT - BOX.height }
const cases = Object.entries(XS).flatMap(([xn, x]) =>
  Object.entries(YS).flatMap(([yn, y]) =>
    ([0, 90, 180, 270] as Rotation[]).flatMap((rotation) =>
      [0.35, 1, 2].flatMap((scale) => [24, 40, 120].map((height) => ({ at: `${xn}·${yn}`, x, y, rotation, scale, height }))),
    ),
  ),
)

test.each(cases)('$at · 보기 $rotation° · 배율 $scale · 높이 $height: 폭 누르는 영역은 ⠿와 겹치지 않는다', ({ x, y, rotation, scale, height }) => {
  const box = { ...BOX, x, y, height }
  const g = placeGrip(box, scale, PAGE, { rotation, mirror: false })
  const grip = { left: g.x, top: g.y, right: g.x + GRIP.width / scale, bottom: g.y + GRIP.height / scale }
  const hit = widthHitArea(box, scale, [{ left: g.x, top: g.y, width: GRIP.width / scale, height: GRIP.height / scale }])
  expect(overlaps(toPage(hit, box, scale), grip)).toBe(false)
  // ⠿가 상자 오른쪽이 아니면 #337 그대로 넓힌다
  if (g.side !== 'right') expect(hit).toEqual(WIDTH_HIT)
})

test('⠿가 오른쪽에 서면(보기 180°) 남는 조각 가운데 가장 큰 것만 남긴다', () => {
  const box = { x: 0, y: 1184, width: 400, height: 40 }
  const g = placeGrip(box, 1, PAGE, { rotation: 180, mirror: false })
  expect(g.side).toBe('right')
  const hit = widthHitArea(box, 1, [{ left: g.x, top: g.y, width: GRIP.width, height: GRIP.height }])
  expect(hit.width * hit.height).toBeGreaterThan(0)
  expect(hit.width * hit.height).toBeLessThan(WIDTH_HIT.width * WIDTH_HIT.height)
})

/** 옆 상자(#342 둘째 증상): 오른쪽에 붙은 상자의 글을 덮지 않는다 */
test.each([0, 4, 8].flatMap((gap) => [0.35, 1, 2].flatMap((scale) => [-20, 0, 20].map((dy) => ({ gap, scale, dy })))))(
  '간격 $gap · 배율 $scale · 세로 어긋남 $dy: 오른쪽에 붙은 상자를 덮지 않는다',
  ({ gap, scale, dy }) => {
    const box = { width: 400, height: 40 }
    const next = { left: box.width + gap, top: dy, width: 300, height: 40 }
    const hit = toPage(widthHitArea(box, scale, [next]), box, scale)
    expect(overlaps(hit, { left: next.left, top: next.top, right: next.left + next.width, bottom: next.top + next.height })).toBe(false)
  },
)

test('멀리 떨어진 상자는 넓힌 영역을 줄이지 않는다', () => {
  const box = { width: 400, height: 40 }
  expect(widthHitArea(box, 1, [{ left: 480, top: 0, width: 300, height: 40 }])).toEqual(WIDTH_HIT)
  expect(widthHitArea(box, 1, [])).toEqual(WIDTH_HIT)
})
