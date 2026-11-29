// @vitest-environment node
import { fingerScrollsOnly, isPenOnlyMode, pressAction, type PressAction, type PressOn } from './penOnly'

test('자동: 펜을 본 뒤에만 손가락이 스크롤만 한다', () => {
  expect(fingerScrollsOnly('auto', false)).toBe(false)
  expect(fingerScrollsOnly('auto', true)).toBe(true)
})

test('켬·끔은 펜과 상관없다', () => {
  expect(fingerScrollsOnly('on', false)).toBe(true)
  expect(fingerScrollsOnly('off', true)).toBe(false)
})

test('모르는 값은 모드가 아니다', () => {
  expect(isPenOnlyMode('auto')).toBe(true)
  expect(isPenOnlyMode('maybe')).toBe(false)
})

// #357 누르기 하나가 무엇을 하는지: 포인터 종류 × 손가락이 화면만 옮기는지(펜 감지) × 누른 곳.
// 손잡이와 지면이 같은 표를 읽어, 펜 감지 뒤 손가락은 손잡이 위에서도 화면만 옮긴다(손잡이를 끌지 않는다).
describe('pressAction 전이표', () => {
  const rows: [pointer: string, fingerScrolls: boolean, on: PressOn, action: PressAction][] = [
    ['touch', true, 'handle', 'pan'],
    ['touch', true, 'paper', 'pan'],
    ['touch', false, 'handle', 'drag'],
    ['touch', false, 'paper', 'tool'],
    ['pen', true, 'handle', 'drag'],
    ['pen', true, 'paper', 'tool'],
    ['pen', false, 'handle', 'drag'],
    ['pen', false, 'paper', 'tool'],
    ['mouse', true, 'handle', 'drag'],
    ['mouse', true, 'paper', 'tool'],
    ['mouse', false, 'handle', 'drag'],
    ['mouse', false, 'paper', 'tool'],
  ]
  test.each(rows)('%s · 손가락은 화면만 %s · %s → %s', (pointer, fingerScrolls, on, action) => {
    expect(pressAction(pointer, fingerScrolls, on)).toBe(action)
  })
})
