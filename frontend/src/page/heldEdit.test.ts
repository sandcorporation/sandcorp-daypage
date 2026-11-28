import { heldEditLost, type HeldEdit } from './pendingEdits'
import { IDENTITY, translate } from './transform'

const BOX = { x: 100, y: 100, width: 200, height: 150 }

// 장이 바뀌는 순간 놓지 않은 끌기 → 「저장되지 않은 n개」에 셀지(#278·#280·#288 같은 꼴).
// 열: 누르기만(SLOP 안) / 끄는 중 줄 위(바뀐 자리) / 끄는 중 줄 사이·빈 자리(제자리) / 놓은 직후(쥔 것 없음)
// 목록 순서의 「줄 사이」는 끄는 줄 바로 옆 틈이다: 틈은 가까운 줄로 놓아(useReorder rowAt, #295) 그 줄이 제 줄이면 over는 null이다.
// 남의 줄에 가까운 틈은 「줄 위」 열과 같다.
type Row = [name: string, press: HeldEdit, overRow: HeldEdit, between: HeldEdit, counts: [boolean, boolean, boolean]]

const TABLE: Row[] = [
  ['선택 획 끌기', { kind: 'strokes', matrix: IDENTITY }, { kind: 'strokes', matrix: translate(40, 0) }, { kind: 'strokes', matrix: IDENTITY }, [false, true, false]],
  ['사진 옮기기', { kind: 'photo', from: BOX, to: null }, { kind: 'photo', from: BOX, to: { ...BOX, x: 160 } }, { kind: 'photo', from: BOX, to: BOX }, [false, true, false]],
  ['사진 크기', { kind: 'photo', from: BOX, to: BOX }, { kind: 'photo', from: BOX, to: { ...BOX, width: 260, height: 195 } }, { kind: 'photo', from: BOX, to: BOX }, [false, true, false]],
  // 글 상자는 가장 멀리 간 거리로 본다: 한 번 끌기로 보면 제자리로 돌아와도 놓을 때 쓴다
  ['글 상자 옮기기', { kind: 'text', moved: 3 }, { kind: 'text', moved: 40 }, { kind: 'text', moved: 40 }, [false, true, true]],
  ['글 상자 폭', { kind: 'text', moved: 0 }, { kind: 'text', moved: 12 }, { kind: 'text', moved: 4 }, [false, true, true]],
  ['지우개', { kind: 'erase', hits: 0 }, { kind: 'erase', hits: 2 }, { kind: 'erase', hits: 0 }, [false, true, false]],
  // 손잡이로 누르면 바로 끌기지만 놓을 자리가 없으면(제 줄 위) 놓아도 순서가 그대로다
  ['레이어 순서(손잡이)', { kind: 'reorder', id: 'l2', active: true, over: null }, { kind: 'reorder', id: 'l2', active: true, over: 'base' }, { kind: 'reorder', id: 'l2', active: true, over: null }, [false, true, false]],
  ['사진 순서(줄)', { kind: 'reorder', id: 'p1', active: false, over: null }, { kind: 'reorder', id: 'p1', active: true, over: 'p2' }, { kind: 'reorder', id: 'p1', active: true, over: null }, [false, true, false]],
]

describe('장 교체 때 놓지 않은 편집', () => {
  test.each(TABLE)('%s', (_, press, overRow, between, [a, b, c]) => {
    expect([heldEditLost(press), heldEditLost(overRow), heldEditLost(between), heldEditLost(null)]).toEqual([a, b, c, false])
  })

  test('고르기(상자·올가미)는 문서를 바꾸지 않아 세지 않는다', () => {
    expect(heldEditLost({ kind: 'pick' })).toBe(false)
  })
})
