import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { PHONE_QUERY, useMediaQuery } from '../components/useIsPhone'
import { isIdentityView, type ViewTransform } from '../page/viewTransform'
import { keyHint } from '../page/shortcuts'
import type { Keymap } from '../page/shortcuts'

type Props = {
  view: ViewTransform
  keymap: Keymap
  onRotate: (dir: 1 | -1) => void
  onMirror: () => void
  onReset: () => void
  /** 작은 화면에서 배율 조작을 같이 펼칠 때(화면 고정 중): 지금 배율과 그 조작. 넓은 화면은 쓰지 않는다 */
  zoom?: { percent: number; control: ReactNode }
}

const ICON = { width: 18, height: 18, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true } as const
const STROKE = { stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
/** 펼친 알약이 화면 왼쪽 끝에서 띄울 거리 */
const EDGE = 8

/**
 * 보기 변환 버튼: 반시계(↺)·시계(↻) 방향으로 90도, 좌우 뒤집기, 원위치.
 * 이 탭의 메모리에만 두는 보기 변환이라 문서·다른 참여자에게는 영향이 없다. 돌리거나 뒤집은 동안에는 원위치 버튼이 강조된다.
 * 넓은 화면은 네 버튼을 그대로 늘어놓고, 작은 화면(PHONE_QUERY)은 「돌리기」 버튼 하나만 두고 누르면 그 위로 펼친다(#395).
 * 펼친 알약은 바깥을 누르거나 Esc로 닫히고, 초점이 안에 있었으면 「돌리기」로 돌아온다.
 * zoom을 주면 그 버튼이 배율까지 펼친다. 아래 막대에 배율 줄을 따로 두면 끊김 표시와 함께 한 줄에 들어가지 않는다(#428).
 */
export function RotateControl({ view, keymap, onRotate, onMirror, onReset, zoom }: Props) {
  const changed = !isIdentityView(view)
  const stateId = useId()
  const popupId = useId()
  const compact = useMediaQuery(PHONE_QUERY)
  const [open, setOpen] = useState(false)
  const dockRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false)
    if (returnFocus) toggleRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!compact || !open) return
    // 초점이 알약 안에 있었을 때만 「돌리기」로 돌려 둔다(쓰던 글 상자의 초점은 빼앗지 않는다)
    const focusInside = () => !!dockRef.current?.contains(document.activeElement)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // 집중 모드 나가기 같은 다른 Esc보다 먼저 펼친 알약만 닫는다
      e.stopPropagation()
      e.preventDefault()
      close(focusInside())
    }
    const onDown = (e: PointerEvent) => {
      if (dockRef.current?.contains(e.target as Node)) return
      close(!!popupRef.current?.contains(document.activeElement))
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerdown', onDown, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onDown, true)
    }
  }, [compact, open, close])

  // 알약 위로 펼친 것이 화면 왼쪽 밖으로 나가면 안으로 민다(돌리기 버튼이 왼쪽 끝에 있을 때)
  useLayoutEffect(() => {
    const popup = popupRef.current
    if (!compact || !open || !popup) return
    popup.style.removeProperty('--rotate-shift')
    const left = popup.getBoundingClientRect().left
    if (left < EDGE) popup.style.setProperty('--rotate-shift', `${EDGE - left}px`)
  }, [compact, open])

  const buttons = (
    <div
      className="rotate-control"
      role="group"
      aria-label="화면 돌리기·뒤집기"
      data-changed={changed || undefined}
    >
      <button type="button" aria-label="화면 반시계 방향으로 돌리기" title={`화면 반시계 방향으로 돌리기${keyHint(keymap, 'rotateCcw')}`} onClick={() => onRotate(-1)}>
        <svg {...ICON}>
          <path d="M4.5 8a6 6 0 1 1-.5 4M4.5 3.5V8H9" {...STROKE} />
        </svg>
      </button>
      <button type="button" aria-label="화면 시계 방향으로 돌리기" title={`화면 시계 방향으로 돌리기${keyHint(keymap, 'rotateCw')}`} onClick={() => onRotate(1)}>
        <svg {...ICON}>
          <path d="M15.5 8a6 6 0 1 0 .5 4M15.5 3.5V8H11" {...STROKE} />
        </svg>
      </button>
      <button
        type="button"
        aria-label="좌우 뒤집기"
        title={`좌우 뒤집기${keyHint(keymap, 'mirror')}`}
        aria-pressed={view.mirror}
        onClick={onMirror}
      >
        <svg {...ICON}>
          <path d="M10 3v14" {...STROKE} strokeDasharray="2 2" />
          <path d="M8 6 3 14h5ZM12 6l5 8h-5Z" {...STROKE} />
        </svg>
      </button>
      <button
        type="button"
        className="view-reset"
        aria-label="원위치"
        aria-describedby={stateId}
        title={changed ? `원위치${keyHint(keymap, 'viewReset')}` : `원위치 (지금 그대로예요)${keyHint(keymap, 'viewReset')}`}
        onClick={onReset}
      >
        <svg {...ICON}>
          <rect x="5" y="3.5" width="10" height="13" rx="1.5" {...STROKE} />
          <path d="M8 8.5 10 6.5l2 2M10 6.5v6" {...STROKE} />
        </svg>
      </button>
      {/* 원위치는 켜고 끄는 단추가 아니라서 aria-pressed 대신 설명으로 알린다(눌림은 「이미 원위치」로 들린다) */}
      <span id={stateId} className="visually-hidden">
        {changed ? '보기가 돌아가거나 뒤집혀 있어요' : '지금 원위치예요'}
      </span>
    </div>
  )

  if (!compact) return buttons
  return (
    <div ref={dockRef} className="rotate-dock" data-changed={changed || undefined}>
      <button
        ref={toggleRef}
        type="button"
        className="rotate-toggle"
        aria-label={zoom ? `화면 돌리기·배율, 지금 ${zoom.percent}%` : '화면 돌리기'}
        title={`${zoom ? '화면 돌리기·뒤집기·배율' : '화면 돌리기·뒤집기'}${changed ? ' (돌아가거나 뒤집혀 있어요)' : ''}`}
        aria-expanded={open}
        aria-controls={open ? popupId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <svg {...ICON}>
          <rect x="6.5" y="8" width="8" height="9" rx="1.5" {...STROKE} />
          <path d="M4 9.5A6.5 6.5 0 0 1 14 3.6M14.5 1.5v2.5H12" {...STROKE} />
        </svg>
        {zoom && <span className="rotate-percent">{zoom.percent}%</span>}
      </button>
      {open && (
        <div ref={popupRef} id={popupId} className="rotate-popup">
          {buttons}
          {zoom?.control}
        </div>
      )}
    </div>
  )
}
