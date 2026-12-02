import { useEffect, useRef } from 'react'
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
