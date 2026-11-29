import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { usePendingEdit } from './pendingEdits'

const IDLE = { dragging: null, over: null, above: false }

/** 줄을 끌기로 보기 전에 이만큼(px) 움직여야 한다(그보다 적으면 누르기) */
export const REORDER_SLOP = 6

type Row = { id: string; top: number; bottom: number }

/**
 * 끄는 손가락 높이(y)에서 놓을 줄. 줄 위면 그 줄, 줄 사이 틈이면 틈의 위·아래 절반으로 가까운 줄,
 * 목록 위 밖이면 첫 줄, 아래 밖이면 끝 줄. rows는 위에서 아래 순서.
 */
export function rowAt(rows: readonly Row[], y: number): Row | undefined {
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (y < r.top) return i === 0 || y >= (rows[i - 1].bottom + r.top) / 2 ? r : rows[i - 1]
    if (y < r.bottom) return r
  }
  return rows[rows.length - 1]
}

type Drag = {
  id: string
  pointerId: number
  startY: number
  /** 손잡이에서 시작했으면 바로 끌기, 줄에서 시작했으면 SLOP을 넘어야 끌기 */
  active: boolean
  fromHandle: boolean
  /** 끌기를 시작할 때 잰 줄들의 세로 자리(보이는 순서) */
  rows: Row[]
  over: string | null
}

/**
 * 목록 줄 순서 바꾸기(레이어·사진 패널). HTML5 끌어 놓기는 아이패드·휴대폰 손가락으로는 거의 되지 않아
 * 포인터 이벤트로 직접 한다. 마우스·펜은 줄 어디서든, 손가락은 손잡이(touch-action: none)에서 끈다
 * (줄을 손가락으로 끌면 목록이 스크롤된다). 놓으면 onReorder(옮긴 id, 놓은 자리의 id).
 */
export function useReorder(onReorder: (from: string, to: string) => void) {
  const rows = useRef(new Map<string, HTMLElement>())
  const drag = useRef<Drag | null>(null)
  // 끄는 줄, 놓을 자리의 줄, 그 자리가 끄는 줄보다 위인지(위면 위쪽 선, 아래면 아래쪽 선)
  const [view, setView] = useState<{ dragging: string | null; over: string | null; above: boolean }>(IDLE)
  // 줄을 끌고 난 뒤 따라오는 click(줄 고르기)을 한 번 막는다
  const swallowClick = useRef(false)
  const reorder = useRef(onReorder)
  useEffect(() => {
    reorder.current = onReorder
  })

  // 창에 단 포인터 듣기를 떼고 끌기를 잊는다(상태는 건드리지 않는다)
  const detach = useRef<() => void>(() => {})
  const stop = useCallback(() => {
    detach.current()
    setView(IDLE)
  }, [])

  const begin = useCallback((id: string, e: ReactPointerEvent, fromHandle: boolean) => {
    if (e.button > 0 || drag.current) return
    const measured = [...rows.current.entries()]
      .map(([rid, el]) => {
        const r = el.getBoundingClientRect()
        return { id: rid, top: r.top, bottom: r.bottom }
      })
      .sort((a, b) => a.top - b.top)
    drag.current = { id, pointerId: e.pointerId, startY: e.clientY, active: fromHandle, fromHandle, rows: measured, over: null }
    if (fromHandle) {
      // 손잡이를 누른 채로 글자 선택·스크롤이 일어나지 않게
      e.preventDefault()
      setView({ dragging: id, over: null, above: false })
    }
    const move = (ev: PointerEvent) => {
      const d = drag.current
      if (!d || ev.pointerId !== d.pointerId) return
      if (!d.active) {
        if (Math.abs(ev.clientY - d.startY) < REORDER_SLOP) return
        d.active = true
      }
      ev.preventDefault()
      const hit = rowAt(d.rows, ev.clientY)
      const over = hit && hit.id !== d.id ? hit.id : null
      d.over = over
      const at = (rid: string | null) => d.rows.findIndex((r) => r.id === rid)
      const above = at(over) < at(d.id)
      setView((v) => (v.dragging === d.id && v.over === over && v.above === above ? v : { dragging: d.id, over, above }))
    }
    const up = (ev: PointerEvent) => {
      const d = drag.current
      if (!d || ev.pointerId !== d.pointerId) return
      const done = ev.type === 'pointerup' && d.active && d.over
      if (d.active && !fromHandle) swallowClick.current = true
      stop()
      if (done) reorder.current(d.id, d.over!)
    }
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    detach.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      drag.current = null
    }
  }, [stop])

  useEffect(() => stop, [stop])

  // 장이 바뀌면 끌던 줄은 앞 장의 것이다: 끌기를 거두어 늦게 놓아도 새 장에 옛 순서를 쓰지 않는다(#288).
  // render 중이라 끄는 줄 표시는 그 뒤에 지운다.
  usePendingEdit(() => {
    const d = drag.current
    if (!d) return null
    if (d.active && !d.fromHandle) swallowClick.current = true
    detach.current()
    queueMicrotask(() => setView(IDLE))
    return { kind: 'reorder', id: d.id, active: d.active, over: d.over }
  })

  /** 줄(li)에 펼친다. 마우스·펜은 줄 어디서든 끌 수 있다. */
  const rowProps = (id: string) => ({
    ref: (el: HTMLElement | null) => {
      if (el) rows.current.set(id, el)
      else rows.current.delete(id)
    },
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.pointerType === 'touch') return
      // 입력 칸(이름 바꾸기) 안에서 누른 것은 글 편집이다
      if ((e.target as HTMLElement).closest('input, textarea')) return
      begin(id, e, false)
    },
    onClickCapture: (e: { preventDefault: () => void; stopPropagation: () => void }) => {
      if (!swallowClick.current) return
      swallowClick.current = false
      e.preventDefault()
      e.stopPropagation()
    },
  })

  /** 손잡이 버튼에 펼친다. 손가락으로도 바로 끈다. */
  const handleProps = (id: string) => ({
    onPointerDown: (e: ReactPointerEvent) => begin(id, e, true),
  })

  /** 끄는 줄은 흐리게, 놓을 자리는 위·아래 선으로 보인다 */
  const rowClass = (id: string): string | false => {
    if (view.dragging === id) return 'dragging'
    if (view.over !== id || !view.dragging) return false
    return view.above ? 'drop-above' : 'drop-below'
  }

  return { rowProps, handleProps, rowClass }
}
