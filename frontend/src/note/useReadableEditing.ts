import { useEffect, useRef, useState } from 'react'
import type * as Y from 'yjs'
import { readTextBoxes } from '../page/doc'
import { clampZoom } from '../page/viewport'
import type { Zoom } from './ZoomControl'

/** 화면에 그려진 글자가 이보다 작으면 읽기 힘들다(px) */
const READ_MIN = 14
/** 확대할 때 맞추는 글자 크기(px) */
const READ_PX = 16

type Options = {
  doc: Y.Doc
  /** 지금 고치는 글 상자 */
  boxId: string | null
  enabled: boolean
  zoom: Zoom
  scale: number
  setZoom: (zoom: Zoom) => void
}

/**
 * 글 상자를 고치는 동안 글이 너무 작으면 그 상자를 가운데로 확대하고, 마치면 앞 배율로 돌린다(#443-11).
 * 보기만 바꾼다(문서의 글꼴 크기는 그대로). 고치는 중에 사람이 배율을 바꿨으면 그 배율을 둔다.
 */
export function useReadableEditing({ doc, boxId, enabled, zoom, scale, setZoom }: Options) {
  const applied = useRef<{ before: Zoom; to: number } | null>(null)
  const center = useRef<string | null>(null)
  // 아래 효과는 고치는 상자가 바뀔 때만 돈다. 그때의 값은 먼저 선 이 효과가 적어 둔다.
  const now = useRef({ enabled, zoom, scale })
  useEffect(() => {
    now.current = { enabled, zoom, scale }
  })

  useEffect(() => {
    const { enabled, zoom, scale } = now.current
    if (boxId === null) {
      const done = applied.current
      applied.current = null
      center.current = null
      if (done && zoom === done.to) setZoom(done.before)
      return
    }
    const box = readTextBoxes(doc).find((b) => b.id === boxId)
    if (!enabled || !box || applied.current || box.fontSize * scale >= READ_MIN) return
    const to = clampZoom(READ_PX / box.fontSize)
    applied.current = { before: zoom, to }
    center.current = boxId
    setZoom(to)
  }, [doc, boxId, setZoom])

  // 확대한 배율이 그려진 뒤에 상자를 가운데로 옮긴다. 상자가 화면보다 넓으면 글이 시작하는 왼쪽 끝을 맞춘다.
  useEffect(() => {
    if (!center.current || applied.current?.to !== scale) return
    const el = document.querySelector(`[data-box-id="${CSS.escape(center.current)}"]`)
    const viewport = el?.closest('.page-viewport')
    center.current = null
    if (!el || !viewport) return
    const box = el.getBoundingClientRect()
    const view = viewport.getBoundingClientRect()
    viewport.scrollLeft += Math.min(box.left + box.width / 2 - (view.left + view.width / 2), box.left - view.left - 8)
    viewport.scrollTop += box.top + box.height / 2 - (view.top + view.height / 2)
  }, [scale])
}

/** 두드림 하나: 거의 안 움직이고 곧 뗀 손가락 */
const TAP_MS = 300
const TAP_SLOP = 10
/** 두 번 두드림: 앞 두드림 뒤 이만큼 안, 그 가까이 */
const DOUBLE_MS = 400
const DOUBLE_SLOP = 30

function boxAt(x: number, y: number): string | null {
  for (const el of document.querySelectorAll<HTMLElement>('[data-box-id]')) {
    const r = el.getBoundingClientRect()
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return el.dataset.boxId ?? null
  }
  return null
}

/**
 * 고치지 않고 읽기: 손가락으로 글 상자를 두 번 두드리면 그 상자를, 상자 밖을 두드리면 null 을 준다(#452).
 * 두드림이 긋기나 고치기가 되는 동안에는 부르는 쪽이 끈다.
 */
export function useBoxPeek(enabled: boolean): string | null {
  const [peek, setPeek] = useState<string | null>(null)
  if (!enabled && peek !== null) setPeek(null)

  useEffect(() => {
    if (!enabled) return
    let down: { id: number; x: number; y: number; at: number } | null = null
    let last: { x: number; y: number; at: number } | null = null
    const onDown = (e: PointerEvent) => {
      const onPage = e.target instanceof Element && e.target.closest('.page-viewport')
      // 둘째 손가락이 닿으면 두드림이 아니다
      down = e.pointerType === 'touch' && e.isPrimary && onPage ? { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp } : null
    }
    const onUp = (e: PointerEvent) => {
      const from = down
      down = null
      if (!from || from.id !== e.pointerId || e.timeStamp - from.at > TAP_MS) return
      const { clientX: x, clientY: y, timeStamp: at } = e
      if (Math.hypot(x - from.x, y - from.y) > TAP_SLOP) return
      const box = boxAt(x, y)
      const double = last !== null && at - last.at <= DOUBLE_MS && Math.hypot(x - last.x, y - last.y) <= DOUBLE_SLOP
      last = double ? null : { x, y, at }
      if (box === null) setPeek(null)
      else if (double) setPeek(box)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointerup', onUp, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('pointerup', onUp, true)
    }
  }, [enabled])

  return enabled ? peek : null
}
