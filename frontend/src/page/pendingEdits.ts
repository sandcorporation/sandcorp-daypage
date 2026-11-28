import { useEffect, useLayoutEffect, useRef } from 'react'
import { IDENTITY } from './transform'

/**
 * 놓아야 문서에 쓰는 끌기(옮기기·크기·돌리기·지우개·목록 순서). 놓기 전에 장이 바뀌면 어느 장에도 남지 않아
 * 「저장되지 않은 n개」에 센다(#280, note/rollover.ts). 장이 바뀌면 끌기는 어느 쪽이든 거두고, 늦게 놓아도 새 장에 쓰지 않는다(#288).
 */

/** 글 상자를 이만큼(지면 px) 움직이지 않고 놓으면 누른 것이다(TextLayer와 같다) */
export const TEXT_DRAG_SLOP = 4

type Box = { x: number; y: number; width: number; height: number }

/** 장이 바뀌는 순간 쥐고 있던(놓지 않은) 끌기의 상태 */
export type HeldEdit =
  /** 고른 획 옮기기·크기·돌리기: 지금까지의 변환 */
  | { kind: 'strokes'; matrix: readonly number[] }
  /** 고르기(상자·올가미): 문서를 바꾸지 않는다 */
  | { kind: 'pick' }
  /** 사진 옮기기·크기: 문서의 자리와 끄는 자리(아직 미리보기가 없으면 null) */
  | { kind: 'photo'; from: Box; to: Box | null }
  /** 글 상자 옮기기·폭: 지금까지 가장 멀리 움직인 거리(지면 px) */
  | { kind: 'text'; moved: number }
  /** 지우개: 놓으면 지울 획 수 */
  | { kind: 'erase'; hits: number }
  /** 목록 순서(레이어·사진): 끄는 줄, 끌기로 본 뒤인지, 지금 놓으면 갈 자리의 줄 */
  | { kind: 'reorder'; id: string; active: boolean; over: string | null }

/** 장이 바뀌는 순간 쥐고 있던 끌기를 「저장되지 않은 편집」으로 셀지. 지금 놓으면 문서가 바뀌는 끌기만 센다. */
export function heldEditLost(held: HeldEdit | null): boolean {
  if (!held) return false
  switch (held.kind) {
    case 'strokes':
      return held.matrix.some((v, i) => v !== IDENTITY[i])
    case 'pick':
      return false
    case 'photo': {
      const { from, to } = held
      return !!to && (to.x !== from.x || to.y !== from.y || to.width !== from.width || to.height !== from.height)
    }
    case 'text':
      return held.moved >= TEXT_DRAG_SLOP
    case 'erase':
      return held.hits > 0
    case 'reorder':
      return held.active && held.over !== null && held.over !== held.id
  }
}

/** 쥐고 있던 끌기를 거두고(늦게 놓아도 쓰지 않게) 그 상태를 돌려준다. 장이 바뀌는 render 중에 부르므로 상태를 바꾸지 않고 ref만 만진다. */
type Take = () => HeldEdit | null

const takers = new Set<{ current: Take }>()

/** 지금 놓지 않은 편집을 모두 거두고 그중 저장되지 않은 수를 돌려준다 */
export function takePendingEdits(): number {
  let count = 0
  for (const take of takers) if (heldEditLost(take.current())) count += 1
  return count
}

export function usePendingEdit(take: Take) {
  const latest = useRef(take)
  // 화면에 반영된 값을 본다: 장이 바뀌는 render에서는 아직 앞 장의 것이어야 한다
  useLayoutEffect(() => {
    latest.current = take
  })
  useEffect(() => {
    takers.add(latest)
    return () => void takers.delete(latest)
  }, [])
}
