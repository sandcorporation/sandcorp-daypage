import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PopoverSideContext, ToolPopover } from '../components/ToolPopover'
import type { PopoverSide } from '../components/popoverPlacement'
import { dockAt, type ToolbarDock } from './toolbarDock'
import { BrushPicker } from './BrushPicker'
import { WidthPanel } from './WidthPanel'
import { ShapePicker } from './ShapePicker'
import { ERASE_FILTERS, ERASER_MODES, type EraseFilter, type EraserMode } from './erase'
import { SHAPES, type ShapeFill, type ShapeKind } from './shapes'
import { InkControl } from './InkControl'
import { FontPicker } from './FontPicker'
import {
  BRUSHES,
  clampOpacity,
  ERASER_SIZE_NAMES,
  PAINT_OPACITIES,
  PAINT_OPACITY_NAMES,
  PAINT_WIDTH_MAX,
  WIDTH_NAMES,
  type Brush,
  type ToolKind,
  type WidthLevel,
} from './tools'
import { PEN_ONLY_MODES, type PenOnlyMode } from './penOnly'
import { keyHint, useKeymap } from './shortcuts'
import { useAnnouncer } from '../components/useAnnouncer'
import { TOUCH_ONLY_QUERY, useMediaQuery } from '../components/useIsPhone'

type Props = {
  tool: ToolKind
  ink: string
  widthLevel: WidthLevel
  canUndo: boolean
  canRedo: boolean
  onTool: (tool: ToolKind) => void
  onInk: (color: string) => void
  onWidth: (level: WidthLevel) => void
  onUndo: () => void
  onRedo: () => void
  font: string
  onFont: (id: string) => void
  /** 글씨 도구이거나 글 상자를 편집 중일 때 글꼴 선택을 보인다 */
  showFont: boolean
  brush: Brush
  onBrush: (brush: Brush) => void
  shape: ShapeKind
  onShape: (shape: ShapeKind) => void
  /** 닫힌 도형의 채움. 없으면 도형 창에 채움 선택을 보이지 않는다 */
  shapeFill?: ShapeFill
  onShapeFill?: (fill: ShapeFill) => void
  pressure: boolean
  onPressure: (on: boolean) => void
  /** 펜 전용 모드. 없으면 설정을 보이지 않는다 */
  penOnly?: PenOnlyMode
  onPenOnly?: (mode: PenOnlyMode) => void
  /** 노트 색(#rrggbb). 기본 잉크 아래에 보인다 */
  noteColors: string[]
  onAddColor: (color: string) => Promise<void>
  onRemoveColor?: (color: string) => void
  /** 최근 쓴 잉크와 스포이트(잉크 창 안). 없으면 보이지 않는다 */
  recentInks?: string[]
  onEyedropper?: () => void
  /** 레이어 버튼으로 여는 레이어 패널 내용. 없으면 버튼을 보이지 않는다 */
  layerPanel?: ReactNode
  /** 사진 버튼으로 여는 사진 패널 내용. 없으면 버튼을 보이지 않는다(사진 저장소가 없을 때) */
  photoPanel?: ReactNode
  /** 직접 정한 굵기(px). 있으면 단계 대신 쓴다 */
  customWidth?: number | null
  /** 굵기를 px로 정했을 때. 없으면 직접 정하기를 보이지 않는다 */
  onCustomWidth?: (px: number) => void
  /** 채색 붓: 굵기 단계·직접 정한 굵기(px)·불투명도·부드러운 가장자리. onPaintLevel이 없으면 채색 버튼을 보이지 않는다 */
  paintLevel?: WidthLevel
  paintWidth?: number | null
  onPaintLevel?: (level: WidthLevel) => void
  onPaintWidth?: (px: number) => void
  paintOpacity?: number
  onPaintOpacity?: (opacity: number) => void
  paintSoft?: boolean
  onPaintSoft?: (soft: boolean) => void
  /** 지우개 크기. 지우개 도구일 때 굵기 버튼이 이 값을 보인다. 없으면 굵기 버튼은 늘 획 굵기다 */
  eraserLevel?: WidthLevel
  eraserWidth?: number | null
  onEraserLevel?: (level: WidthLevel) => void
  onEraserWidth?: (px: number) => void
  /** 지우개 방식(범위·획·올가미)과 거르기(모두·펜만·형광펜만). 고르는 함수가 없으면 지우개 창에 보이지 않는다 */
  eraserMode?: EraserMode
  onEraserMode?: (mode: EraserMode) => void
  eraseFilter?: EraseFilter
  onEraseFilter?: (filter: EraseFilter) => void
  /** 이 장 모두 지우기(확인은 부른 쪽이 묻는다). 없으면 버튼을 두지 않는다 */
  onClearPage?: () => void
  /** 선택·이동: 내가 그린 획만 고르기. onSelectMine이 없으면 선택 버튼에 창을 두지 않는다 */
  selectMine?: boolean
  onSelectMine?: (on: boolean) => void
  /** 선택·이동: 빈 곳에서 끌 때 상자 대신 올가미로 두르기. onSelectLasso가 없으면 고르는 모양을 보이지 않는다 */
  selectLasso?: boolean
  onSelectLasso?: (on: boolean) => void
  /** 집중 모드(머리글·칩을 숨기고 종이만). 없으면 버튼을 보이지 않는다 */
  focus?: boolean
  onFocus?: (on: boolean) => void
  /** 넓은 화면에서 도구 막대를 붙인 가장자리(휴대폰은 늘 위) */
  dock?: ToolbarDock
  /** 손잡이로 옮겼을 때. 없으면 손잡이를 보이지 않는다 */
  onDock?: (dock: ToolbarDock) => void
}

/** 도구 창은 도구 막대가 붙은 가장자리의 반대쪽으로 연다 */
const POPOVER_SIDE: Record<ToolbarDock, PopoverSide> = { left: 'right', right: 'left', top: 'below', bottom: 'above' }
const ARROW_DOCK: Record<string, ToolbarDock> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom' }

/**
 * 도구 막대 손잡이. 끌면 가장 가까운 가장자리를 미리 보이고, 놓으면 그곳에 붙인다. 화살표 키로도 옮긴다.
 */
function DockGrip({ dock, onDock }: { dock: ToolbarDock; onDock: (dock: ToolbarDock) => void }) {
  const [target, setTarget] = useState<ToolbarDock | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const view = () => ({ width: window.innerWidth, height: window.innerHeight })
  return (
    <>
      <button
        type="button"
        className="toolbar-grip"
        aria-label="도구 막대 옮기기"
        title="끌어서 왼쪽·오른쪽·위·아래로 옮겨요 (화살표 키로도)"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          start.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerMove={(e) => {
          const s = start.current
          if (!s) return
          if (target === null && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 6) return
          setTarget(dockAt({ x: e.clientX, y: e.clientY }, view()))
        }}
        onPointerUp={() => {
          if (target && target !== dock) onDock(target)
          start.current = null
          setTarget(null)
        }}
        onPointerCancel={() => {
          start.current = null
          setTarget(null)
        }}
        onKeyDown={(e) => {
          const next = ARROW_DOCK[e.key]
          if (!next) return
          e.preventDefault()
          onDock(next)
        }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          {[4, 8, 12].flatMap((y) => [6, 10].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.3" fill="currentColor" />))}
        </svg>
      </button>
      {target && createPortal(<div className="dock-preview" data-dock={target} aria-hidden="true" />, document.body)}
    </>
  )
}

const PEN_ICON = 'M4 18l1-4L15 4l3 3L8 17z'
/** 붓: 자루와 넓은 붓끝 */
const PAINT_ICON = 'M14 3l5 5-7 7-5-5zM7 10l-2.5 2.5a3 3 0 004 4L11 14M4 19c1.5 0 2.5-1 2.5-2.5'
const HIGHLIGHTER_ICON = 'M6 14l7-9 4 3-7 9H6zM4 19h14'

/** 형광펜은 따로 버튼을 두지 않고 펜 버튼 창 안에 둔다(펜 버튼이 지금 펜·형광펜을 보여 준다). */
const TOOLS: { kind: ToolKind; label: string; icon: string }[] = [
  { kind: 'pen', label: '펜', icon: PEN_ICON },
  { kind: 'paint', label: '채색', icon: PAINT_ICON },
  { kind: 'shape', label: '도형', icon: '' },
  { kind: 'text', label: '글씨', icon: 'M5 5h12M11 5v13M8 18h6' },
  { kind: 'eraser', label: '지우개', icon: 'M8 18l-4-4 9-9 5 5-8 8zM8 18h10' },
  { kind: 'select', label: '선택·이동', icon: 'M5 4l12 6-5 1.5L10 17z' },
]

/** 손가락이 이만큼 움직이면 막대를 미는 것으로 본다. 브라우저가 스크롤을 시작하기(터치 slop) 전에 켜야 스냅이 걸린다 */
const SWIPE_MIN_PX = 4

/**
 * 막대가 넘쳐 스크롤되면 넘친 쪽을 data-more(start·end, 축은 data-more-axis)로 알린다(#308).
 * CSS가 그쪽 끝을 흐리게 해 단추가 더 있다는 것을 보인다.
 */
function markOverflow(el: HTMLElement) {
  const vertical = el.scrollHeight - el.clientHeight > 1
  const horizontal = !vertical && el.scrollWidth - el.clientWidth > 1
  const pos = vertical ? el.scrollTop : el.scrollLeft
  const max = vertical ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth
  const more = vertical || horizontal ? [pos > 1 && 'start', pos < max - 1 && 'end'].filter(Boolean).join(' ') : ''
  if (more) {
    el.dataset.more = more
    el.dataset.moreAxis = vertical ? 'y' : 'x'
  } else {
    delete el.dataset.more
    delete el.dataset.moreAxis
  }
}

/**
 * 옆으로 스크롤되는 막대는 처음 연 자리(맨 왼쪽)에서 오른쪽 끝 칸이 반쯤 걸쳐 보이지 않게, 남는 폭을 칸 사이 간격에 나눠
 * 마지막으로 온전히 보이는 칸이 막대 오른쪽 안쪽에 닿게 한다(#420-6). 막대는 화면 폭을 그대로 쓴다. 칸이 모두 들어가면 건드리지 않는다.
 */
function fitToColumns(el: HTMLElement) {
  el.style.columnGap = ''
  const vertical = el.scrollHeight - el.clientHeight > 1
  if (vertical || el.scrollWidth - el.clientWidth <= 1) return
  const cs = getComputedStyle(el)
  const pad = parseFloat(cs.paddingRight) || 0
  const gap = parseFloat(cs.columnGap) || 0
  const avail = el.clientWidth
  const kids = [...el.children].filter((c): c is HTMLElement => c instanceof HTMLElement)
  let fit = -1
  for (let i = 0; i < kids.length; i++) {
    if (kids[i].offsetLeft + kids[i].offsetWidth + pad <= avail + 0.5) fit = i
    else break
  }
  // 구분선으로 끝나지 않게 한다
  while (fit > 0 && kids[fit].classList.contains('tool-sep')) fit--
  if (fit < 1 || fit === kids.length - 1) return
  const leftover = avail - (kids[fit].offsetLeft + kids[fit].offsetWidth + pad)
  // 다음 칸은 막대 안쪽 가장자리(avail) 너머에서 시작해야 한 조각도 비치지 않는다: 간격을 padding 만큼은 벌린다
  const extra = Math.max(leftover / fit, pad - gap)
  if (extra > 0.25 && extra <= 10 && extra * fit <= leftover + pad) el.style.columnGap = `${gap + extra}px`
}

/**
 * 넘쳐 스크롤되는 막대 안 단추로 초점이 오면 그 단추가 다 보이게 막대만 스크롤한다(#324).
 * 브라우저의 초점 스크롤은 단추가 몇 px라도 보이면 움직이지 않아, 끝 단추가 흐린 끝에 걸려 거의 가려진다.
 */
function revealFocused(bar: HTMLElement, target: HTMLElement) {
  // 막대에서 띄운 창(포털)의 초점도 React에서는 막대로 올라온다: 막대 DOM 안의 것만 본다
  if (target === bar || !bar.contains(target)) return
  const r = target.getBoundingClientRect()
  const b = bar.getBoundingClientRect()
  const left = b.left + bar.clientLeft
  const top = b.top + bar.clientTop
  if (r.left < left) bar.scrollLeft -= left - r.left
  else if (r.right > left + bar.clientWidth) bar.scrollLeft += r.right - (left + bar.clientWidth)
  if (r.top < top) bar.scrollTop -= top - r.top
  else if (r.bottom > top + bar.clientHeight) bar.scrollTop += r.bottom - (top + bar.clientHeight)
}

export function Toolbar(props: Props) {
  const touchOnly = useMediaQuery(TOUCH_ONLY_QUERY)
  const { tool, ink, widthLevel, canUndo, canRedo, onTool, onInk, onWidth, onUndo, onRedo, font, onFont, showFont } = props
  const { brush, onBrush, pressure, onPressure, noteColors, onAddColor, onRemoveColor, layerPanel, shape, onShape } = props
  const [shapeOpen, setShapeOpen] = useState(false)
  const shapeRef = useRef<HTMLButtonElement>(null)
  const [widthOpen, setWidthOpen] = useState(false)
  const widthRef = useRef<HTMLButtonElement>(null)
  const customWidth = props.customWidth ?? null
  const onCustomWidth = props.onCustomWidth
  // 채색 붓을 들면 굵기 버튼이 채색 굵기(24·48·96·px≤200)를 보인다
  const paintMode = tool === 'paint' && props.onPaintLevel !== undefined
  const paintLevel = props.paintLevel ?? 1
  const paintWidthPx = props.paintWidth ?? null
  const [paintOpen, setPaintOpen] = useState(false)
  const paintRef = useRef<HTMLButtonElement>(null)
  const paintOpacity = props.paintOpacity ?? 0.6
  // 지우개를 들면 굵기 버튼 자리에 지우개 크기(작게·보통·크게·px)가 들어간다
  const eraserMode = tool === 'eraser' && props.onEraserLevel !== undefined
  const eraserLevel = props.eraserLevel ?? 1
  const eraserWidth = props.eraserWidth ?? null
  const widthName = eraserMode
    ? eraserWidth === null
      ? ERASER_SIZE_NAMES[eraserLevel]
      : `${eraserWidth}px`
    : paintMode
      ? paintWidthPx === null
        ? WIDTH_NAMES[paintLevel]
        : `${paintWidthPx}px`
      : customWidth === null
        ? WIDTH_NAMES[widthLevel]
        : `${customWidth}px`
  const widthLabel = eraserMode ? '지우개 크기' : '굵기'
  // 굵기 버튼의 줄 두께: 지금 굵기를 버튼 안에 들어가게 줄여 보인다
  const widthLine = paintMode
    ? paintWidthPx === null
      ? 4 + paintLevel * 3
      : Math.min(10, Math.max(2, Math.round(paintWidthPx / 12)))
    : customWidth === null
      ? 2 + widthLevel * 3
      : Math.min(10, Math.max(1, Math.round(customWidth / 3)))
  // 지우개 버튼의 동그라미 크기: 단계는 8·12·16, 직접 정한 지름은 줄여서
  const eraserDot = eraserWidth === null ? 8 + eraserLevel * 4 : Math.min(16, Math.max(4, Math.round(eraserWidth / 3)))
  const shapeInfo = SHAPES.find((s) => s.id === shape) ?? SHAPES[0]
  const [layersOpen, setLayersOpen] = useState(false)
  const layersRef = useRef<HTMLButtonElement>(null)
  const [photosOpen, setPhotosOpen] = useState(false)
  const photosRef = useRef<HTMLButtonElement>(null)
  // 선택·이동 버튼을 다시 누르면 여는 창: 고르는 모양(상자·올가미), 내가 그린 획만 고르기
  const [selectOpen, setSelectOpen] = useState(false)
  const selectRef = useRef<HTMLButtonElement>(null)
  const [brushOpen, setBrushOpen] = useState(false)
  const penRef = useRef<HTMLButtonElement>(null)
  const brushName = BRUSHES.find((b) => b.id === brush)?.name ?? BRUSHES[0].name
  // 펜 버튼이 다시 고를 펜 쪽 도구: 마지막으로 쓴 펜이나 형광펜
  const [lastPen, setLastPen] = useState<'pen' | 'highlighter'>(tool === 'highlighter' ? 'highlighter' : 'pen')
  if ((tool === 'pen' || tool === 'highlighter') && tool !== lastPen) setLastPen(tool)
  const penActive = tool === 'pen' || tool === 'highlighter'
  const penName = lastPen === 'highlighter' ? '형광펜' : brushName
  const dock = props.dock ?? 'left'
  const keymap = useKeymap()
  const { node: announced, announce } = useAnnouncer()
  const navRef = useRef<HTMLElement>(null)
  // 막대 크기를 --note-toolbar-w·h로 알린다. 막대 위에 뜨는 것(곡선 막대)과 막대에 덮이는 지면의 여백이 줄 수에 맞춰 비켜선다.
  useLayoutEffect(() => {
    const el = navRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const root = document.documentElement
    const update = () => {
      root.style.setProperty('--note-toolbar-w', `${el.offsetWidth}px`)
      root.style.setProperty('--note-toolbar-h', `${el.offsetHeight}px`)
      markOverflow(el)
    }
    const fit = () => {
      fitToColumns(el)
      update()
    }
    fit()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    // 막대 너비를 고정해 두므로 바깥 폭이 바뀌는 것(회전·창 크기)은 부모를 보고 다시 맞춘다
    const parentObserver = el.parentElement ? new ResizeObserver(fit) : null
    if (el.parentElement) parentObserver?.observe(el.parentElement)
    // 손가락으로 미는 동안(관성 포함)만 data-swipe를 달아 CSS가 칸 경계에 붙게 한다(#415-13). 키보드·코드가 단추를 보이려고
    // 옮기는 스크롤에는 스냅을 걸지 않는다: 끝에 맞춘 그 자리를 칸 시작으로 되돌려 단추가 가려진다(#324).
    let touching = false
    let start: { x: number; y: number } | null = null
    let settle: number | undefined
    const rest = () => {
      window.clearTimeout(settle)
      settle = window.setTimeout(() => delete el.dataset.swipe, 200)
    }
    // 탭만 할 때는 스냅을 걸지 않는다: 손가락이 정해진 거리 이상 움직였을 때만 켠다(#420-6)
    const onTouchStart = (e: TouchEvent) => {
      touching = true
      start = { x: e.touches[0]?.clientX ?? 0, y: e.touches[0]?.clientY ?? 0 }
      window.clearTimeout(settle)
    }
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0]
      if (!start || !t || el.dataset.swipe !== undefined) return
      if (Math.hypot(t.clientX - start.x, t.clientY - start.y) >= SWIPE_MIN_PX) el.dataset.swipe = ''
    }
    const onTouchEnd = () => {
      touching = false
      start = null
      rest()
    }
    const onScroll = () => {
      markOverflow(el)
      if (!touching && el.dataset.swipe !== undefined) rest()
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: true })
    el.addEventListener('touchend', onTouchEnd, { passive: true })
    el.addEventListener('touchcancel', onTouchEnd, { passive: true })
    // 단추가 늘거나 줄어도(사진 단추 등) 막대 크기는 그대로일 수 있다
    const children = typeof MutationObserver === 'undefined' ? null : new MutationObserver(fit)
    children?.observe(el, { childList: true })
    return () => {
      observer.disconnect()
      parentObserver?.disconnect()
      children?.disconnect()
      el.removeEventListener('scroll', onScroll)
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onTouchEnd)
      window.clearTimeout(settle)
      root.style.removeProperty('--note-toolbar-w')
      root.style.removeProperty('--note-toolbar-h')
    }
  }, [])
  return (
    <PopoverSideContext.Provider value={POPOVER_SIDE[dock]}>
    <nav ref={navRef} aria-label="도구" className="toolbar" data-dock={dock} onFocus={(e) => e.target instanceof HTMLElement && revealFocused(e.currentTarget, e.target)}>
      {props.onDock && <DockGrip dock={dock} onDock={props.onDock} />}
      {TOOLS.map((t) =>
        t.kind === 'pen' ? (
          <div key={t.kind} className="tool-anchor">
            <button
              ref={penRef}
              type="button"
              className="tool-btn"
              aria-label={`펜 (${penName})`}
              title={`펜 (${penName})${keyHint(keymap, lastPen)} · 다시 누르면 펜 종류·형광펜 · Shift+드래그로 직선`}
              aria-pressed={penActive}
              aria-haspopup="dialog"
              aria-expanded={brushOpen}
              onClick={() => (penActive ? setBrushOpen((v) => !v) : onTool(lastPen))}
            >
              <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
                <path
                  d={lastPen === 'highlighter' ? HIGHLIGHTER_ICON : t.icon}
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
              <span className="tool-label" aria-hidden="true">{lastPen === 'highlighter' ? '형광펜' : t.label}</span>
              <span className="tool-corner" aria-hidden="true" />
            </button>
            {brushOpen && (
              <ToolPopover title="펜" anchor={penRef} onClose={() => setBrushOpen(false)}>
                <BrushPicker
                  brush={tool === 'highlighter' ? null : brush}
                  onBrush={(b) => {
                    onBrush(b)
                    if (tool !== 'pen') onTool('pen')
                    setBrushOpen(false)
                  }}
                >
                  <p className="tool-pop-caption brush-group">형광펜</p>
                  <button
                    type="button"
                    className="brush-option"
                    aria-pressed={tool === 'highlighter'}
                    aria-label="형광펜: 글씨 위에 반투명하게 칠해요"
                    onClick={() => {
                      onTool('highlighter')
                      setBrushOpen(false)
                    }}
                  >
                    <svg width="156" height="44" viewBox="0 0 156 44" aria-hidden="true">
                      <rect x="8" y="14" width="140" height="16" rx="3" fill="#F2C230" opacity="0.6" />
                    </svg>
                    <span className="brush-text">
                      <span className="brush-name">형광펜</span>
                      <span className="brush-desc">글씨 위에 반투명하게 칠해요</span>
                    </span>
                  </button>
                  <label className="pressure-toggle">
                    필압 따라 굵기 바꾸기
                    <input type="checkbox" checked={pressure} onChange={(e) => onPressure(e.target.checked)} />
                  </label>
                  <p className="tool-pop-caption">펜슬·태블릿은 누르는 세기로, 마우스·손가락은 쓰는 속도로 굵기가 바뀌어요.</p>
                  {props.onPenOnly && (
                    <div className="pen-only" role="radiogroup" aria-label="손가락">
                      <p className="tool-pop-caption pen-only-title">손가락</p>
                      <div className="pen-only-options">
                        {PEN_ONLY_MODES.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            role="radio"
                            aria-checked={(props.penOnly ?? 'auto') === m.id}
                            aria-label={`손가락 ${m.name}: ${m.desc}`}
                            className="pen-only-option"
                            onClick={() => props.onPenOnly?.(m.id)}
                          >
                            {m.name}
                          </button>
                        ))}
                      </div>
                      <p className="tool-pop-caption">
                        {PEN_ONLY_MODES.find((m) => m.id === (props.penOnly ?? 'auto'))?.desc}. 펜을 쥔 손바닥이 닿아도 선이 생기지
                        않아요.
                      </p>
                    </div>
                  )}
                </BrushPicker>
              </ToolPopover>
            )}
          </div>
        ) : t.kind === 'paint' ? (
          props.onPaintLevel && (
            <div key={t.kind} className="tool-anchor">
              <button
                ref={paintRef}
                type="button"
                className="tool-btn"
                aria-label="채색"
                title={`채색${keyHint(keymap, 'paint')} · 다시 누르면 불투명도·부드러움 · 색이 겹치면 섞여요`}
                aria-pressed={tool === 'paint'}
                aria-haspopup="dialog"
                aria-expanded={paintOpen}
                onClick={() => (tool === 'paint' ? setPaintOpen((v) => !v) : onTool('paint'))}
              >
                <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
                  <path d={t.icon} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
                </svg>
                <span className="tool-label" aria-hidden="true">{t.label}</span>
                <span className="tool-corner" aria-hidden="true" />
              </button>
              {paintOpen && (
                <ToolPopover title="채색" anchor={paintRef} onClose={() => setPaintOpen(false)}>
                  <p className="tool-pop-caption">색이 겹치면 물감처럼 섞이고, 선 위에 칠해도 선이 비쳐요.</p>
                  <div className="width-options" role="group" aria-label="불투명도">
                    {PAINT_OPACITY_NAMES.map((name, i) => (
                      <button
                        key={name}
                        type="button"
                        className="width-option"
                        aria-pressed={paintOpacity === PAINT_OPACITIES[i]}
                        onClick={() => props.onPaintOpacity?.(PAINT_OPACITIES[i])}
                      >
                        <span className="width-dot" style={{ width: 14, height: 14, opacity: PAINT_OPACITIES[i] }} />
                        {name}
                      </button>
                    ))}
                  </div>
                  <label className="paint-opacity">
                    불투명도 {Math.round(paintOpacity * 100)}%
                    <input
                      type="range"
                      aria-label="불투명도"
                      min={10}
                      max={100}
                      value={Math.round(paintOpacity * 100)}
                      onChange={(e) => {
                        const v = clampOpacity(Number(e.target.value) / 100)
                        if (v !== null) props.onPaintOpacity?.(v)
                      }}
                    />
                  </label>
                  <label className="pressure-toggle">
                    부드러운 가장자리
                    <input type="checkbox" checked={props.paintSoft ?? false} onChange={(e) => props.onPaintSoft?.(e.target.checked)} />
                  </label>
                </ToolPopover>
              )}
            </div>
          )
        ) : t.kind === 'shape' ? (
          <div key={t.kind} className="tool-anchor">
            <button
              ref={shapeRef}
              data-shape-tool
              type="button"
              className="tool-btn"
              aria-label={`도형: ${shapeInfo.name}`}
              title={`도형: ${shapeInfo.name}${keyHint(keymap, 'shape')} · 다시 누르면 도형 종류`}
              aria-pressed={tool === 'shape'}
              aria-haspopup="dialog"
              aria-expanded={shapeOpen}
              onClick={() => (tool === 'shape' ? setShapeOpen((v) => !v) : onTool('shape'))}
            >
              <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
                <path d={shapeInfo.icon} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
              {/* 도형 종류는 다시 눌러야 열리니 지금 도형을 글로 보인다(#443-32) */}
              <span className="tool-label" aria-hidden="true">{shapeInfo.name}</span>
              <span className="tool-corner" aria-hidden="true" />
            </button>
            {shapeOpen && (
              <ToolPopover title="도형" anchor={shapeRef} onClose={() => setShapeOpen(false)}>
                <ShapePicker
                  shape={shape}
                  onShape={(s) => {
                    onShape(s)
                    setShapeOpen(false)
                  }}
                  fill={props.shapeFill}
                  onFill={props.onShapeFill}
                />
              </ToolPopover>
            )}
          </div>
        ) : t.kind === 'select' && props.onSelectMine ? (
          <div key={t.kind} className="tool-anchor">
            <button
              ref={selectRef}
              type="button"
              className="tool-btn"
              aria-label={props.selectMine ? '선택·이동 (내 획만)' : '선택·이동'}
              title={`선택·이동${props.selectLasso ? ' · 올가미' : ''}${props.selectMine ? ' (내가 그린 획만)' : ''}${keyHint(keymap, 'select')} · 다시 누르면 설정`}
              aria-pressed={tool === 'select'}
              aria-haspopup="dialog"
              aria-expanded={selectOpen}
              onClick={() => (tool === 'select' ? setSelectOpen((v) => !v) : onTool('select'))}
            >
              <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
                <path d={t.icon} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
              <span className="tool-label" aria-hidden="true">{t.label}</span>
              <span className="tool-corner" aria-hidden="true" />
            </button>
            {selectOpen && (
              <ToolPopover title="선택·이동" anchor={selectRef} onClose={() => setSelectOpen(false)}>
                <p className="tool-pop-caption">
                  획·글 상자를 누르거나 {props.selectLasso ? '올가미' : '상자'}로 둘러 고른 뒤 끌어서 옮기고, 손잡이로 키우거나 돌려요.{' '}
                  {touchOnly ? '오른쪽 아래 ‘더해 고르기’' : 'shift+누르기(터치는 오른쪽 아래 ‘더해 고르기’)'}로 고른 것에 더하거나 빼요.
                  고른 것은 아래 ‘지우기’ 단추로 지워요.
                </p>
                {props.onSelectLasso && (
                  <div className="pen-only" role="radiogroup" aria-label="고르는 모양">
                    <p className="tool-pop-caption pen-only-title">빈 곳에서 끌면</p>
                    <div className="pen-only-options">
                      {[
                        { lasso: false, name: '상자', desc: '네모 상자로 둘러 고르기' },
                        { lasso: true, name: '올가미', desc: '지나간 길로 둘러 고르기' },
                      ].map((m) => (
                        <button
                          key={m.name}
                          type="button"
                          role="radio"
                          aria-checked={(props.selectLasso ?? false) === m.lasso}
                          aria-label={`${m.name}: ${m.desc}`}
                          className="pen-only-option"
                          onClick={() => props.onSelectLasso?.(m.lasso)}
                        >
                          {m.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <label className="pressure-toggle">
                  내가 그린 획만 고르기
                  <input type="checkbox" checked={props.selectMine ?? false} onChange={(e) => props.onSelectMine?.(e.target.checked)} />
                </label>
                <p className="tool-pop-caption">켜 두면 다른 사람이 그린 획은 눌러도 고르거나 옮기지 않아요. 이 브라우저에만 기억해요.</p>
              </ToolPopover>
            )}
          </div>
        ) : (
        <button
          key={t.kind}
          type="button"
          className="tool-btn"
          aria-label={t.label}
          title={`${t.label}${keyHint(keymap, t.kind)}${t.kind === 'highlighter' ? ' · Shift+드래그로 직선' : ''}`}
          aria-pressed={tool === t.kind}
          onClick={() => onTool(t.kind)}
        >
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
            <path d={t.icon} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
          </svg>
          <span className="tool-label" aria-hidden="true">{t.label}</span>
        </button>
        ),
      )}
      {showFont && <FontPicker font={font} onFont={onFont} />}
      <div className="tool-sep" />
      {/* | 색 · 굵기 |: 색 버튼과 굵기 버튼을 나란히 두고 앞뒤 구분선으로 한 묶음 */}
      <InkControl
        ink={ink}
        onInk={onInk}
        noteColors={noteColors}
        onAddColor={onAddColor}
        onRemoveColor={onRemoveColor}
        recentInks={props.recentInks}
        onEyedropper={props.onEyedropper}
      />
      <div className="tool-anchor" data-keeps-editing="">
        <button
          ref={widthRef}
          type="button"
          className="swatch-btn width-btn"
          aria-label={`${widthLabel}: ${widthName}`}
          title={`${widthLabel}: ${widthName}`}
          aria-haspopup="dialog"
          aria-expanded={widthOpen}
          onClick={() => setWidthOpen((v) => !v)}
        >
          {eraserMode ? (
            <span className="width-dot" style={{ width: eraserDot, height: eraserDot }} aria-hidden="true" />
          ) : (
            <span className="width-line" style={{ height: widthLine }} aria-hidden="true" />
          )}
          <span className="width-name">{widthName}</span>
          <span className="tool-corner" aria-hidden="true" />
        </button>
      </div>
      {widthOpen && (
        <ToolPopover title={eraserMode ? '지우개' : widthLabel} anchor={widthRef} onClose={() => setWidthOpen(false)} keepsEditing>
          {eraserMode ? (
            <>
              {props.onEraserMode && (
                <div className="pen-only" role="radiogroup" aria-label="지우는 방식">
                  <p className="tool-pop-caption pen-only-title">방식</p>
                  <div className="pen-only-options">
                    {ERASER_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        role="radio"
                        aria-checked={(props.eraserMode ?? 'stroke') === m.id}
                        aria-label={`${m.name}: ${m.desc}`}
                        title={m.desc}
                        className="pen-only-option"
                        onClick={() => props.onEraserMode?.(m.id)}
                      >
                        {m.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {props.onEraseFilter && (
                <div className="pen-only" role="radiogroup" aria-label="지울 대상">
                  <p className="tool-pop-caption pen-only-title">지울 대상</p>
                  <div className="pen-only-options">
                    {ERASE_FILTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        role="radio"
                        aria-checked={(props.eraseFilter ?? 'all') === f.id}
                        className="pen-only-option"
                        onClick={() => props.onEraseFilter?.(f.id)}
                      >
                        {f.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {props.eraserMode !== 'lasso' && (
                <WidthPanel
                  widthLevel={eraserLevel}
                  customWidth={eraserWidth}
                  onWidth={(level) => props.onEraserLevel?.(level)}
                  onCustomWidth={props.onEraserWidth}
                  onDone={() => setWidthOpen(false)}
                  names={ERASER_SIZE_NAMES}
                  round
                />
              )}
              {props.onClearPage && (
                <button
                  type="button"
                  className="btn eraser-clear"
                  onClick={() => {
                    // 창이 닫히면 이 단추는 사라진다. 확인 창이 닫힐 때 창을 연 버튼으로 돌아오게 먼저 옮긴다
                    widthRef.current?.focus()
                    setWidthOpen(false)
                    props.onClearPage?.()
                  }}
                >
                  이 장 모두 지우기
                </button>
              )}
            </>
          ) : paintMode ? (
            <WidthPanel
              widthLevel={paintLevel}
              customWidth={paintWidthPx}
              onWidth={(level) => props.onPaintLevel?.(level)}
              onCustomWidth={props.onPaintWidth}
              onDone={() => setWidthOpen(false)}
              max={PAINT_WIDTH_MAX}
            />
          ) : (
            <WidthPanel
              widthLevel={widthLevel}
              customWidth={customWidth}
              onWidth={onWidth}
              onCustomWidth={onCustomWidth}
              onDone={() => setWidthOpen(false)}
            />
          )}
        </ToolPopover>
      )}
      <div className="tool-sep" />
      {layerPanel && (
        <div className="tool-anchor">
          <button
            ref={layersRef}
            type="button"
            className="tool-btn"
            aria-label="레이어"
            title="레이어"
            aria-haspopup="dialog"
            aria-expanded={layersOpen}
            onClick={() => setLayersOpen((v) => !v)}
          >
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
              <path d="M11 3l8 4-8 4-8-4zM3 11l8 4 8-4M3 15l8 4 8-4" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
            </svg>
            <span className="tool-label" aria-hidden="true">레이어</span>
          </button>
          {layersOpen && (
            <ToolPopover title="레이어" anchor={layersRef} align="bottom" onClose={() => setLayersOpen(false)}>
              {layerPanel}
            </ToolPopover>
          )}
        </div>
      )}
      {props.photoPanel && (
        <div className="tool-anchor">
          <button
            ref={photosRef}
            type="button"
            className="tool-btn"
            aria-label="사진"
            title="사진"
            aria-haspopup="dialog"
            aria-expanded={photosOpen}
            aria-pressed={photosOpen}
            onClick={() => setPhotosOpen((v) => !v)}
          >
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
              <rect x="3" y="4.5" width="16" height="13" rx="2" stroke="currentColor" strokeWidth="1.8" />
              <circle cx="8" cy="9" r="1.6" fill="currentColor" />
              <path d="M4 16l4.5-4.5 3 3 2.5-2.5L18 16" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
            </svg>
            <span className="tool-label" aria-hidden="true">사진</span>
          </button>
          {photosOpen && (
            <ToolPopover title="사진" anchor={photosRef} align="bottom" focusFirst onClose={() => setPhotosOpen(false)}>
              {props.photoPanel}
            </ToolPopover>
          )}
        </div>
      )}
      <button type="button" className="tool-btn" aria-label="되돌리기" title={`되돌리기${keyHint(keymap, 'undo')}`} aria-disabled={!canUndo || undefined} onClick={() => {
        if (!canUndo) return
        onUndo()
        announce('되돌렸어요')
      }}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M7 5L3 9l4 4M3 9h9a5 5 0 010 10h-2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="tool-label" aria-hidden="true">되돌리기</span>
      </button>
      <button type="button" className="tool-btn" aria-label="다시하기" title={`다시하기${keyHint(keymap, 'redo')}`} aria-disabled={!canRedo || undefined} onClick={() => {
        if (!canRedo) return
        onRedo()
        announce('다시 했어요')
      }}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M13 5l4 4-4 4M17 9H8a5 5 0 000 10h2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="tool-label" aria-hidden="true">다시하기</span>
      </button>
      {props.onFocus && (
        <button
          type="button"
          className="tool-btn"
          aria-label="집중 모드"
          title={props.focus ? '집중 모드 (Esc로 끝내요)' : `집중 모드${keyHint(keymap, 'focus')}: 머리글을 숨기고 종이만 크게`}
          aria-pressed={!!props.focus}
          onClick={() => props.onFocus?.(!props.focus)}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            {props.focus ? (
              <path d="M8 3v5H3M12 3v5h5M8 17v-5H3M12 17v-5h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            ) : (
              <path d="M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            )}
          </svg>
          <span className="tool-label" aria-hidden="true">집중 모드</span>
        </button>
      )}
      {announced}
    </nav>
    </PopoverSideContext.Provider>
  )
}
