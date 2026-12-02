import { renderHook, act } from '@testing-library/react'
import type { PointerEvent } from 'react'
import * as Y from 'yjs'
import { heldEditLost, takePendingEdits, type HeldEdit } from './pendingEdits'
import { IDENTITY } from './transform'
import { useEditTools } from './useEditTools'
import { useReorder } from './useReorder'
import { addStroke, readStrokes } from './doc'

const STROKE = { id: 's1', tool: 'pen' as const, color: '#000000', width: 4, points: [100, 100, 0.5, 200, 100, 0.5], author: '나', createdAt: 1 }

const EVENT = { shiftKey: false } as PointerEvent<HTMLDivElement>

function written() {
  const doc = new Y.Doc()
  addStroke(doc, STROKE, null)
  return doc
}

// 놓아야 쓰는 끌기의 같은 꼴(#280): 장이 바뀌는 순간 놓지 않았으면 하나로 센다
describe('놓기 전의 편집', () => {
  test.each([
    ['획 지우개', 'stroke'],
    ['범위 지우개', 'range'],
  ] as const)('%s로 획을 긋는 중이면 세고, 늦게 떼도 지우지 않는다', (_, eraserMode) => {
    const doc = written()
    const { result } = renderHook(() => useEditTools(doc, 'eraser', null, undefined, 1, undefined, 20, null, false, { eraserMode }))
    const tool = result.current.eraserTool
    act(() => void tool.down?.({ x: 150, y: 100 }, EVENT))
    expect(takePendingEdits()).toBe(1)
    expect(takePendingEdits()).toBe(0)
    act(() => tool.up?.({ x: 150, y: 100 }, EVENT))
    expect(readStrokes(doc)).toHaveLength(1)
  })

  test('고른 획을 옮기는 중이면 센다. 움직이지 않았거나 상자로 고르는 중이면 세지 않는다', () => {
    const doc = written()
    const { result } = renderHook(() => useEditTools(doc, 'select', null))
    const drag = (from: [number, number], to?: [number, number]) => {
      act(() => void result.current.pointerTool?.down?.({ x: from[0], y: from[1] }, EVENT))
      if (to) act(() => result.current.pointerTool?.move?.({ x: to[0], y: to[1] }))
      return takePendingEdits()
    }
    expect(drag([150, 100])).toBe(0)
    expect(drag([150, 100], [250, 200])).toBe(1)
    expect(drag([600, 600], [700, 700])).toBe(0)
  })

  test('목록 순서를 끄는 중이면 세고, 늦게 놓아도 옮기지 않는다', () => {
    const moved = vi.fn()
    const { result } = renderHook(() => useReorder(moved))
    const row = (top: number) => ({ getBoundingClientRect: () => ({ top, bottom: top + 20 }) }) as HTMLElement
    result.current.rowProps('a').ref(row(0))
    result.current.rowProps('b').ref(row(20))
    act(() => result.current.handleProps('a').onPointerDown({ button: 0, pointerId: 1, clientY: 10, preventDefault() {} } as never))
    const fire = (type: string) => {
      const e = new window.MouseEvent(type, { clientY: 30, cancelable: true })
      Object.defineProperty(e, 'pointerId', { value: 1 })
      act(() => void window.dispatchEvent(e))
    }
    fire('pointermove')
    expect(takePendingEdits()).toBe(1)
    fire('pointerup')
    expect(moved).not.toHaveBeenCalled()
  })

  // #288 손잡이를 누르고 제 줄 위에 있을 때 장이 바뀌면 셀 것은 없지만, 끌기는 거두어 장이 바뀐 뒤 끌어 놓아도 옮기지 않는다
  test('목록 순서 끌기는 장이 바뀌면 놓을 자리가 없어도 거두고, 그 뒤에 끌어 놓아도 옮기지 않는다', async () => {
    const moved = vi.fn()
    const { result } = renderHook(() => useReorder(moved))
    const row = (top: number) => ({ getBoundingClientRect: () => ({ top, bottom: top + 20 }) }) as HTMLElement
    result.current.rowProps('a').ref(row(0))
    result.current.rowProps('b').ref(row(20))
    act(() => result.current.handleProps('a').onPointerDown({ button: 0, pointerId: 1, clientY: 10, preventDefault() {} } as never))
    expect(result.current.rowClass('a')).toBe('dragging')
    const fire = (type: string, clientY: number) => {
      const e = new window.MouseEvent(type, { clientY, cancelable: true })
      Object.defineProperty(e, 'pointerId', { value: 1 })
      act(() => void window.dispatchEvent(e))
    }
    fire('pointermove', 12)
    expect(takePendingEdits()).toBe(0)
    // 끄는 줄 표시는 장이 바뀌는 render 뒤에 지운다
    await act(async () => {})
    fire('pointermove', 30)
    fire('pointerup', 30)
    expect(moved).not.toHaveBeenCalled()
    expect(result.current.rowClass('a')).toBe(false)
    expect(result.current.rowClass('b')).toBe(false)
  })
})

// 서버가 장 교체 때 버린 편집을 세는 규칙과 같은 수를 낸다(backend/tests/test_sealing_boundary.py ACTIONS, #298·#302):
// 한 번의 동작 = 1개. 몇 개를 건드렸든(획 여럿·사진 여럿·레이어 줄 둘) 하나로 센다. 놓지 않은 끌기가 아닌 동작
// (선택 지우기·레이어 지우기)은 놓을 것이 없어 클라이언트에 쥔 끌기가 없다: 서버에 닿은 갱신이 1개로 센다.
describe('놓지 않은 끌기 하나 = 1개 (서버 셈과 같다)', () => {
  const moved = [...IDENTITY]
  moved[4] = 40
  const box = { x: 0, y: 0, width: 10, height: 10 }
  const actions: [string, HeldEdit, number][] = [
    ['획 여럿 옮기기 · 크기 · 돌리기', { kind: 'strokes', matrix: moved }, 1],
    ['획 옮기기 뒤 제자리로', { kind: 'strokes', matrix: IDENTITY }, 0],
    ['지우개로 획 여럿 지우기 · 자르기', { kind: 'erase', hits: 7 }, 1],
    ['사진 순서', { kind: 'reorder', id: 'p1', active: true, over: 'p0' }, 1],
    ['레이어 순서', { kind: 'reorder', id: 'L1', active: true, over: 'L2' }, 1],
    ['사진 옮기기', { kind: 'photo', from: box, to: { ...box, x: 5 } }, 1],
    ['글 상자 옮기기', { kind: 'text', moved: 30 }, 1],
    ['고르기만', { kind: 'pick' }, 0],
  ]
  test.each(actions)('%s → %i', (_, held, want) => {
    expect(Number(heldEditLost(held))).toBe(want)
  })
})
