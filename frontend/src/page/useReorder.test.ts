import { rowAt } from './useReorder'

// 줄 셋(높이 40, 사이 틈 4px): a 0–40, b 44–84, c 88–128
const ROWS = [
  { id: 'a', top: 0, bottom: 40 },
  { id: 'b', top: 44, bottom: 84 },
  { id: 'c', top: 88, bottom: 128 },
]

describe('놓을 줄(rowAt)', () => {
  test.each([
    ['줄 위', 60, 'b'],
    ['줄 위쪽 끝', 44, 'b'],
    ['줄 아래쪽 끝 바로 밖은 틈', 84, 'b'],
    ['a·b 틈의 위 절반', 41, 'a'],
    ['a·b 틈의 아래 절반', 43, 'b'],
    ['a·b 틈의 가운데', 42, 'b'],
    ['b·c 틈의 위 절반', 85, 'b'],
    ['b·c 틈의 아래 절반', 87, 'c'],
    ['목록 위 밖', -30, 'a'],
    ['목록 아래 밖', 400, 'c'],
  ])('%s', (_, y, id) => {
    expect(rowAt(ROWS, y)?.id).toBe(id)
  })

  test('줄이 없으면 없다', () => {
    expect(rowAt([], 10)).toBeUndefined()
  })
})
