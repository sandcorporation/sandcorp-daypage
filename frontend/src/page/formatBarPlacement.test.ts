import { describe, expect, test } from 'vitest'
import { PAGE_WIDTH } from './geometry'
import { formatBarBelow, shiftIntoBounds } from './formatBarPlacement'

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

describe('formatBarBelow', () => {
  test.each([
    { top: 20, height: 48, below: true },
    { top: 55, height: 48, below: true },
    { top: 56, height: 48, below: false },
    { top: 100, height: 128, below: true }, // 폰에서 세 줄로 접힌 막대
    { top: 136, height: 128, below: false },
  ])('상자 위 여유 $top · 막대 높이 $height → 아래 $below', ({ top, height, below }) => {
    expect(formatBarBelow(top, height)).toBe(below)
  })
})
