import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type MutableRefObject, type PointerEvent, type ReactNode } from 'react'
import { focusSpot } from '../components/focusSpot'
import { isPressable, ownsSpace } from '../components/pressable'
import * as Y from 'yjs'
import { addStroke, newId, readStroke, readStrokes, round, strokesMap, type Stroke } from './doc'
import { PAGE_HEIGHT, PAGE_WIDTH, clampToPage, fitScale, type Point } from './geometry'
import { canDrawOn, DIM, highlightPlan, layerOf, layerPlan, layersMap, readLayers, type Layer } from './layers'
import { strokeBounds, unionRect, type Rect } from './hit'
import { fromPixelRect, PaintedStrokes, toPixelRect, union } from './inkScene'
import { canvasPixelRatio, fillPath, MAX_CANVAS_PIXELS, paintColorStrokes, paintLayers, paintOpacity, paintStroke, paintStrokes, softRadius, type PixelRect } from './render'
import { appendPlan, paintedOf, type Painted } from './inkCache'
import type { EditPreview } from './useEditTools'
import { transformPoints, type Matrix } from './transform'
import { getKeymap, matches } from './shortcuts'
import { DEFAULT_PAINT_OPACITY, fountainPressure, strokeWidth, type Brush, type ToolKind, type WidthLevel } from './tools'
import { closesPopover } from '../components/outsidePress'
import { PAN_START_EVENT, TouchPan, scrollNearest } from './touchPan'
import { straightPoints } from './straight'
import { smoothPoints, smoothTailFrom } from './inkSmooth'
import { DEFAULT_SHAPE, closedShape, curvePoints, densify, shapePoints, type ShapeKind } from './shapes'
import { DEFAULT_PAPER, paperPalette, paperStyle, type Paper } from './paper'
import { FingerScrollsContext, ViewContext } from './viewContext'
import { pressAction } from './penOnly'
import { passedToPaper } from './boxPress'
import { VIEW_IDENTITY, clientToPage, isIdentityView, pageToDisplay, pageViewBox, sameView, viewBox, viewCss, type ViewTransform } from './viewTransform'
import { anchorAt, fitScaleIn, isPanButton, pinchZoom, scrollAfterZoom, wheelZoom, type ClientPoint, type ZoomAnchor } from './viewport'

/** 곡선: 첫 점·직전 점에서 이만큼(화면 px) 안을 누르면 닫기·끝내기로 본다 */
const CURVE_SNAP_PX = 22
/** 곡선: 이 시간(ms) 안에 같은 자리를 다시 누르면 두 번 누르기 */
const DOUBLE_TAP_MS = 400
/** 펜슬 터치 이벤트로 긋는 획의 activePointer(포인터 id는 0 이상이라 겹치지 않는다) */
const STYLUS_POINTER = -1
/** 전체 다시 그리기를 나누는 칸(캔버스 픽셀)과, 한 프레임에 칸을 그리는 데 쓸 시간 */
const TILE_PX = 256
const TILE_BUDGET_MS = 10
/** 한 프레임에 이보다 많은 획이 바뀌면 전체 다시 그리기로 */
const BULK_CHANGES = 300

const isColorStroke = (s: Stroke) => s.tool === 'paint' || typeof s.fill === 'number'

type InkTool = 'pen' | 'highlighter' | 'paint'
const inkTool = (tool: ToolKind): tool is InkTool => tool === 'pen' || tool === 'highlighter' || tool === 'paint'
type PressureSample = { pressure: number; pointerType: string; timeStamp: number }

export type PointerTool = {
  /** 이 도구가 포인터를 직접 처리하면 true를 돌려준다. */
  down?: (p: Point, e: PointerEvent<HTMLDivElement>) => boolean
  /** e는 스크롤로 다시 계산할 때 없다 */
  move?: (p: Point, e?: PointerEvent<HTMLDivElement>) => void
  up?: (p: Point, e: PointerEvent<HTMLDivElement>) => void
  /** 동작을 결과 없이 거둔다(두 번째 손가락이 닿아 스크롤로 바뀔 때). 없으면 그 자리에서 up으로 끝낸다. */
  cancel?: () => void
  /** 누르지 않고 올려만 둔 위치에서 보일 커서(손잡이 등). null이면 도구 기본 커서. p가 null이면 지면을 벗어났다. */
  hover?: (p: Point | null) => string | null
  /** 끌어서 무언가를 옮기는 중이면 true. 손가락·펜은 이때 브라우저 스크롤이 끌기를 가져가지 못하게 막는다. */
  grabbing?: () => boolean
}

type Props = {
  doc: Y.Doc
  tool: ToolKind
  ink: string
  widthLevel: WidthLevel
  /** 직접 정한 굵기(px). 있으면 단계 대신 쓴다 */
  customWidth?: number | null
  /** 채색 붓: 굵기(px)·불투명도(0.1~1)·부드러운 가장자리 */
  paintWidth?: number
  paintOpacity?: number
  paintSoft?: boolean
  /** 펜 종류(펜·도형일 때 쓴다) */
  brush?: Brush
  /** 도형 도구에서 고른 도형 */
  shape?: ShapeKind
  /** 닫힌 도형의 채움 불투명도(0이면 테두리만) */
  shapeFill?: number
  /** 스포이트: 다음 한 번의 지면 터치가 그 자리의 합성 색(종이+채색+잉크)을 집어 onPick으로 알린다 */
  picking?: boolean
  onPick?: (color: string) => void
  /** 노트 종이(모양·여백 선·색). 없으면 기본 줄 노트 */
  paper?: Paper
  /** 내지 이미지 주소의 앞부분(paper.image가 있을 때 맨 아래에 깐다). 운영자 화면은 staff 쪽 주소 */
  paperImages?: string
  /** 펜 전용 모드(penOnly.ts): 손가락은 그리지 않고 한 손가락으로도 스크롤한다 */
  fingerScrolls?: boolean
  /** 펜(스타일러스) 입력을 처음 봤을 때 */
  onPenSeen?: () => void
  /** 화면 고정: 손가락 스크롤·핀치와 휠 확대로 화면이 움직이지 않는다(확대·축소 버튼과 단축키는 그대로) */
  viewLocked?: boolean
  /** 여러 손가락으로 짧게 톡(2: 되돌리기, 3: 다시하기에 쓴다) */
  onFingerTap?: (fingers: number) => void
  /** 지우개 반지름(장 좌표). 주면 포인터 자리에 그 크기의 동그라미를 보인다(판타블렛처럼 커서가 없어도 지울 자리가 보이게) */
  eraserRadius?: number
  /** 곡선을 찍는 동안 찍은 점 수가 바뀔 때(0이면 곡선이 끝났다). 되돌리기 버튼을 켜고 끄는 데 쓴다 */
  onCurveChange?: (points: number) => void
  /** 곡선을 찍는 동안 바깥(되돌리기 키·버튼)에서 마지막 점을 지울 수 있게 채워 준다 */
  curveControl?: MutableRefObject<{ undoPoint: () => void } | null>
  /** 필압 따라 굵기 바꾸기. 끄면 굵기가 일정한 획을 그린다 */
  pressureOn?: boolean
  /** 새 획을 넣을 레이어(지금 그리는 레이어) */
  layer?: string
  /** 내 화면에서만 숨긴 레이어 */
  hiddenLayers?: ReadonlySet<string>
  /** 레이어 탭에서 고르거나 올린 레이어: 나머지는 흐리게, 이 레이어는 이름표 달린 상자로 표시 */
  highlightLayer?: string | null
  /** 지금 그리는 레이어가 잠겼거나 내가 숨겨 그리지 못했을 때 */
  onDrawBlocked?: (reason: 'locked' | 'hidden') => void
  author: string
  readOnly?: boolean
  /** 지우개·선택·글씨처럼 그리기 외 도구의 포인터 처리 */
  pointerTool?: PointerTool
  /** 펜의 지우개 버튼(button 5, buttons & 32)을 누른 채 그을 때 쓰는 지우개. 떼면 원래 도구로 돌아간다 */
  penEraserTool?: PointerTool
  /** 내가 만든 변경에 붙는 origin(되돌리기 추적용) */
  origin?: unknown
  onPointerMove?: (p: Point | null) => void
  onScale?: (scale: number) => void
  /** 'fit'이면 화면 폭에 맞추고, 숫자면 그 배율로 보인다(넘치면 가로 스크롤) */
  zoom?: 'fit' | number
  /** 맞춤 배율을 폭뿐 아니라 높이에도 맞춘다(집중 모드: 종이 전체가 보이게) */
  fitHeight?: boolean
  /** Ctrl+휠·핀치로 배율을 바꾸고 싶을 때. anchor 아래의 종이 자리는 바뀐 뒤에도 그대로다. */
  onZoom?: (zoom: number, anchor: ClientPoint) => void
  /** 포인터를 누를 때마다 불린다(되돌리기 단위 나누기) */
  onGestureStart?: () => void
  /** 장 좌표계(1600×2400) 위에 올라가는 DOM 레이어(글 상자, 커서 등) */
  children?: ReactNode
  /** 종이 바로 위·채색과 잉크 아래에 깔리는 DOM 레이어(사진). 포인터는 받지 않는다 */
  underlay?: ReactNode
  /** 선택 표시 등 획 위에 겹쳐 그리는 오버레이 */
  overlay?: (ctx: CanvasRenderingContext2D) => void
  /**
   * 끄는 동안의 미리보기(useEditTools): 옮기는 획은 문서에 쓰기 전에 옮겨 보여 주고(놓을 때 한 번만 저장),
   * 지우개를 올려 둔 자리에서 지워질 획은 흐리게 그리고 점선 상자로 감싼다(화면에만). 바뀌면 overlay도 다시 그린다.
   */
  editPreview?: EditPreview
  /** 이 탭에서만 쓰는 보기 변환(회전·거울). 장 좌표와 문서는 그대로다. */
  view?: ViewTransform
  /** 값이 바뀌면(원위치·폭에 맞추기를 누를 때마다) 종이 맨 위·가로 가운데로 스크롤한다. 배율·보기가 같아도 옮긴다. */
  home?: number
}

export function PageView({
  doc,
  tool,
  ink,
  widthLevel,
  customWidth = null,
  paintWidth = 48,
  paintOpacity: paintAlpha = DEFAULT_PAINT_OPACITY,
  paintSoft = false,
  brush,
  shape = DEFAULT_SHAPE,
  shapeFill = 0,
  picking = false,
  onPick,
  eraserRadius,
  paper = DEFAULT_PAPER,
  paperImages,
  fingerScrolls = false,
  onPenSeen,
  viewLocked = false,
  onFingerTap,
  onCurveChange,
  curveControl,
  pressureOn = true,
  layer,
  hiddenLayers,
  highlightLayer,
  onDrawBlocked,
  author,
  readOnly = false,
  pointerTool,
  penEraserTool,
  origin,
  onPointerMove,
  onScale,
  onGestureStart,
  zoom = 'fit',
  fitHeight = false,
  onZoom,
  children,
  underlay,
  overlay,
  editPreview,
  view = VIEW_IDENTITY,
  home = 0,
}: Props) {
  const drawHintId = useId()
  const viewportRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const inkCanvasRef = useRef<HTMLCanvasElement>(null)
  // 채색 획은 잉크 아래 색 캔버스에 multiply로 겹친다(render.ts paintColorStrokes)
  const colorCanvasRef = useRef<HTMLCanvasElement>(null)
  const liveCanvasRef = useRef<HTMLCanvasElement>(null)
  const [scale, setScale] = useState(0.5)
  const drawing = useRef<Stroke | null>(null)
  // 손잡이 등에 올렸을 때의 커서(어느 도구가 정했는지와 함께)
  const [hover, setHover] = useState<{ tool?: PointerTool; cursor: string | null }>({ cursor: null })
  // 만년필: 앞 점의 위치·시각·필압(속도로 필압을 만들 때 쓴다)
  const lastSample = useRef<{ x: number; y: number; t: number; p: number } | null>(null)
  /** Shift 직선의 시작점(직선으로 바뀐 획만). 손을 떼면 비운다. */
  const straight = useRef<{ x: number; y: number; p: number } | null>(null)
  // 긋는 중인 획의 받은 그대로의 점. 획에는 이것을 고른 점을 둔다(inkSmooth.ts).
  const rawInk = useRef<number[]>([])
  /** 도형 도구: 끌기 시작한 곳 */
  const shapeStart = useRef<Point | null>(null)
  /** n점 곡선: 찍은 점들과 마지막으로 찍은 점(두 번 눌러 끝내기 판정용) */
  const curve = useRef<{ controls: Point[]; last: { x: number; y: number; t: number } } | null>(null)
  // 찍은 점 수(완료·취소 막대를 보이고 숨기는 데만 쓴다)
  const [curveCount, setCurveCount] = useState(0)
  // 지우개 동그라미(포인터를 따라 자주 움직이므로 리액트 상태 대신 스타일을 바로 바꾼다)
  const ringRef = useRef<HTMLDivElement>(null)
  // 곡선: 마지막으로 올려 둔 다음 점 자리, 그 자리가 첫 점 닫기 자리인지
  const curveHover = useRef<Point | null>(null)
  const curveNearFirst = useRef(false)
  // 지금 처리 중인 포인터. 두 번째 손가락·손바닥이 한 획에 섞이지 않게 한다.
  const activePointer = useRef<number | null>(null)
  // 펜 지우개 버튼으로 지우는 중(이번 누르기는 지금 도구 대신 penEraserTool이 받는다)
  const penErasing = useRef(false)
  // 마지막 포인터 화면 위치. 누른 채 스크롤하면 이 위치로 장 좌표를 다시 계산한다.
  const lastClient = useRef<{ x: number; y: number } | null>(null)
  // 터치: 한 손가락은 그리기(도구 동작), 두 손가락은 스크롤·핀치
  const touchPan = useRef(new TouchPan())
  // 고른 것을 손가락으로 끄는 중(브라우저 스크롤을 막아야 한다)
  const touchGrab = useRef(false)
  // 이번 방문에서 펜 입력을 봤는지(펜 전용 모드 '자동'의 근거)
  const penSeen = useRef(false)
  // 핀치: 두 손가락이 닿은 순간의 배율·종이 위치·스크롤. 끄는 동안은 종이에 transform으로만 미리 보이고(캔버스를 다시
  // 그리지 않는다), 손을 떼면 한 번에 배율을 확정한다. 매 프레임 배율을 바꾸면 다시 그리기와 스크롤 보정이 겹쳐 출렁였다.
  const pinch = useRef<{
    scale: number
    frameLeft: number
    frameTop: number
    scrollLeft: number
    scrollTop: number
    target: number | null
    anchor: ClientPoint | null
    raf: number
  } | null>(null)
  const dpr = canvasPixelRatio(PAGE_WIDTH * scale, PAGE_HEIGHT * scale, window.devicePixelRatio || 1)
  const pixelScale = scale * dpr

  // 배율을 바꾸기 전에 적어 두는 기준점. 없으면 상자 가운데. 바뀐 뒤 그 아래의 종이 자리로 스크롤을 맞춘다.
  const requested = useRef<{ zoom: number; anchor: ClientPoint } | null>(null)
  const restore = useRef<ZoomAnchor | null>(null)
  const viewRef = useRef(view)
  const scaleRef = useRef(scale)
  scaleRef.current = scale
  // 보기 변환이 바뀌면 지금 화면 가운데에 있는 장 자리를 적어 두었다가, 바뀐 모양에서도 그 자리가 가운데에 오게 스크롤한다.
  // 렌더 중이라 DOM은 아직 이전 보기다(여기서 읽는 값이 이전 보기의 것이다).
  const centerKeep = useRef<Point | null>(null)
  const targetScale = useRef(scale)
  if (!sameView(viewRef.current, view)) {
    const vp = viewportRef.current
    const frame = frameRef.current
    if (vp && frame) {
      const box = vp.getBoundingClientRect()
      centerKeep.current = clientToPage(viewRef.current, box.left + vp.clientWidth / 2, box.top + vp.clientHeight / 2, frame.getBoundingClientRect(), scaleRef.current)
    }
  }
  viewRef.current = view
  // 종이 맨 위로 가는 중에는 가운데·기준점을 지키지 않는다(지키면 돌린 채 밀린 자리가 원위치의 빈 종이로 남는다)
  const homeRef = useRef(home)
  const homePending = useRef(false)
  if (homeRef.current !== home) {
    homeRef.current = home
    homePending.current = true
    centerKeep.current = null
  }
  const lockedRef = useRef(viewLocked)
  lockedRef.current = viewLocked

  useLayoutEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const update = () => {
      const box = pageViewBox(viewRef.current)
      // 옆 여백(떠 있는 막대 자리)은 종이가 쓸 수 없는 폭이다
      const style = getComputedStyle(el)
      const width = el.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
      const s = zoom === 'fit' ? (fitHeight ? fitScaleIn(width, el.clientHeight, box) : fitScale(width, box.width)) : zoom
      const frame = frameRef.current
      if (frame && s !== scaleRef.current && !restore.current && !homePending.current) {
        const req = requested.current
        requested.current = null
        const box = el.getBoundingClientRect()
        const point =
          req && req.zoom === zoom ? req.anchor : { clientX: box.left + el.clientWidth / 2, clientY: box.top + el.clientHeight / 2 }
        restore.current = anchorAt(point, frame.getBoundingClientRect(), scaleRef.current)
      }
      targetScale.current = s
      setScale(s)
      onScale?.(s)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [onScale, zoom, fitHeight, view])

  useLayoutEffect(() => {
    const el = viewportRef.current
    const frame = frameRef.current
    const anchor = restore.current
    if (!el || !frame || !anchor) return
    restore.current = null
    frame.style.transform = ''
    frame.style.transformOrigin = ''
    const next = scrollAfterZoom(anchor, frame.getBoundingClientRect(), scale, { left: el.scrollLeft, top: el.scrollTop })
    el.scrollLeft = next.left
    el.scrollTop = next.top
  }, [scale])

  useLayoutEffect(() => {
    const keep = centerKeep.current
    const vp = viewportRef.current
    const frame = frameRef.current
    if (!keep || !vp || !frame) return
    const box = vp.getBoundingClientRect()
    const at = pageToDisplay(view, keep, scale)
    const rect = frame.getBoundingClientRect()
    vp.scrollLeft += rect.left + at.x - (box.left + vp.clientWidth / 2)
    vp.scrollTop += rect.top + at.y - (box.top + vp.clientHeight / 2)
    if (Math.abs(scale - targetScale.current) < 1e-9) centerKeep.current = null
  }, [view, scale])

  // 위의 스크롤 보정들 뒤에 둔다. 새 배율이 그려질 때까지 기다린다.
  useLayoutEffect(() => {
    const vp = viewportRef.current
    if (!homePending.current || !vp || Math.abs(scale - targetScale.current) >= 1e-9) return
    homePending.current = false
    vp.scrollLeft = (vp.scrollWidth - vp.clientWidth) / 2
    vp.scrollTop = 0
  }, [home, view, scale])

  // 두 손가락 스크롤: 손가락 이벤트가 번갈아 오면 가운데 점이 ±소수점으로 흔들리는데, 스크롤 값이 정수로 반올림되며
  // 한쪽으로 조금씩 쌓였다. 소수점은 모아 두었다가 1px이 될 때 반영한다.
  const panCarry = useRef({ x: 0, y: 0 })
  const panBy = useCallback((dx: number, dy: number) => {
    const frame = frameRef.current
    if (!frame) return
    const c = panCarry.current
    c.x += dx
    c.y += dy
    const ix = Math.trunc(c.x)
    const iy = Math.trunc(c.y)
    c.x -= ix
    c.y -= iy
    if (ix || iy) scrollNearest(frame, ix, iy)
  }, [])

  /** 핀치 미리보기: 종이를 기준점(손가락 가운데)을 중심으로 transform으로 키워 보인다. 스크롤로 움직인 만큼은 빼고 계산한다. */
  const previewPinch = useCallback(() => {
    const pz = pinch.current
    const frame = frameRef.current
    const vp = viewportRef.current
    if (!pz || !frame || !vp) return
    pz.raf = 0
    const ratio = touchPan.current.pinchRatio()
    if (ratio !== null) {
      pz.target = pinchZoom(pz.scale, 1, ratio)
      const c = touchPan.current.centerPoint()
      pz.anchor = { clientX: c.x, clientY: c.y }
    }
    if (pz.target === null || !pz.anchor) return
    const left = pz.frameLeft - (vp.scrollLeft - pz.scrollLeft)
    const top = pz.frameTop - (vp.scrollTop - pz.scrollTop)
    const k = pz.target / pz.scale
    frame.style.transformOrigin = `${pz.anchor.clientX - left}px ${pz.anchor.clientY - top}px`
    frame.style.transform = `scale(${k})`
  }, [])

  /** 핀치 끝: 미리 보인 배율을 한 번에 확정한다. 기준점 아래의 종이 자리는 그대로다. */
  const commitPinch = useCallback(() => {
    const pz = pinch.current
    const frame = frameRef.current
    const vp = viewportRef.current
    pinch.current = null
    if (!pz || !frame || !vp) return
    if (pz.raf) cancelAnimationFrame(pz.raf)
    if (pz.target === null || !pz.anchor || !onZoom || Math.abs(pz.target - scaleRef.current) < 0.002) {
      frame.style.transform = ''
      frame.style.transformOrigin = ''
      return
    }
    const left = pz.frameLeft - (vp.scrollLeft - pz.scrollLeft)
    const top = pz.frameTop - (vp.scrollTop - pz.scrollTop)
    // transform이 걸린 채라 getBoundingClientRect를 쓸 수 없다. 스크롤을 뺀 원래 자리로 기준점의 종이 좌표를 적는다.
    restore.current = anchorAt(pz.anchor, { left, top }, scaleRef.current)
    requested.current = { zoom: pz.target, anchor: pz.anchor }
    onZoom(pz.target, pz.anchor)
  }, [onZoom])

  // Ctrl(⌘)+휠·트랙패드 핀치: 마우스 위치를 기준으로 연속 확대·축소. 브라우저 확대를 막아야 하므로 passive가 아니어야 한다.
  const wheelAcc = useRef<{ delta: number; point: ClientPoint; frame: number } | null>(null)
  useEffect(() => {
    const el = viewportRef.current
    if (!el || !onZoom) return
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      e.preventDefault()
      if (lockedRef.current) return
      const acc = wheelAcc.current
      if (acc) {
        acc.delta += e.deltaY
        acc.point = { clientX: e.clientX, clientY: e.clientY }
        return
      }
      wheelAcc.current = {
        delta: e.deltaY,
        point: { clientX: e.clientX, clientY: e.clientY },
        frame: requestAnimationFrame(() => {
          const a = wheelAcc.current
          wheelAcc.current = null
          if (!a) return
          const next = wheelZoom(scaleRef.current, a.delta)
          if (Math.abs(next - scaleRef.current) < 0.0005) return
          requested.current = { zoom: next, anchor: a.point }
          onZoom(next, a.point)
        }),
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
      if (wheelAcc.current) cancelAnimationFrame(wheelAcc.current.frame)
    }
  }, [onZoom])

  // 끌어 옮기기: Space를 누른 채 왼쪽 버튼, 또는 가운데 버튼. 글을 쓰는 중의 Space는 가로채지 않는다.
  const [spaceHeld, setSpaceHeld] = useState(false)
  const pan = useRef<{ id: number; x: number; y: number } | null>(null)
  useEffect(() => {
    if (readOnly && !onZoom) return
    const typing = (t: EventTarget | null) =>
      t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))
    // 가져간 Space는 반복과 뗌까지 막는다. 하나라도 흘리면 마우스로 누른 단추에 남은 초점 때문에 뗄 때 그 단추가 눌린다
    let taken = false
    const down = (e: KeyboardEvent) => {
      if (e.key !== ' ' || typing(e.target) || ownsSpace(e.target)) return
      e.preventDefault()
      taken = true
      setSpaceHeld(true)
    }
    const up = (e: KeyboardEvent) => {
      if (e.key !== ' ') return
      if (taken) e.preventDefault()
      taken = false
      setSpaceHeld(false)
    }
    const blur = () => {
      taken = false
      setSpaceHeld(false)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [readOnly, onZoom])

  // 캔버스에 그려 둔 획과 그 범위(inkScene.ts). 지우기·옮기기·미리보기가 바뀌면 그 자리만 다시 그린다.
  const scene = useRef(new PaintedStrokes())
  // 잉크 캔버스에 무엇까지 그려져 있는지(inkCache.ts). null이면 새 획을 덧그리지 못해 그 자리를 다시 그린다.
  const painted = useRef<Painted | null>(null)
  // 옮기는 중인 획: 잉크·색 캔버스에서 빼 두고, 한 장 그림(moveSprite)으로 만들어 위 캔버스에 변환만 걸어 그린다.
  // 그래서 끄는 동안에는 획 수와 상관없이 그림 한 장만 옮긴다.
  const shownMove = useRef<{ ids: Set<string>; m: Matrix } | null>(null)
  const moveSprite = useRef<{ canvas: HTMLCanvasElement; rect: Rect } | null>(null)
  // 지우개를 올려 둔 자리에서 지워질 획(흐리게 그린다)
  const shownDoomed = useRef<Set<string> | null>(null)
  // 다음 프레임에 할 일: 전체 다시 그리기, 바뀐 획(더함·고침·지움), 위 캔버스(선택 상자 등) 다시 그리기,
  // 아직 못 그린 칸(전체 다시 그리기는 칸으로 나눠 보이는 곳부터 프레임마다 조금씩 그린다)
  // rescan: 그려 둔 획 목록(scene)을 문서에서 새로 읽어야 하는지(배율·숨김만 바뀌었으면 획은 그대로다)
  const pending = useRef({
    full: true,
    rescan: true,
    changes: new Map<string, 'add' | 'update' | 'delete'>(),
    top: true,
    frame: 0,
    tiles: [] as PixelRect[],
  })
  // 그리기 함수들이 읽는 최신 값(프레임 콜백은 렌더 사이에 돈다)
  const canvasW = Math.round(PAGE_WIDTH * scale * dpr)
  const canvasH = Math.round(PAGE_HEIGHT * scale * dpr)
  const latest = useRef({ doc, pixelScale, scale, hiddenLayers, highlightLayer, editPreview, overlay, eraserRadius, canvasW, canvasH })
  latest.current = { doc, pixelScale, scale, hiddenLayers, highlightLayer, editPreview, overlay, eraserRadius, canvasW, canvasH }

  /**
   * 잉크·색 캔버스의 region(픽셀 사각형)만 지우고 그 자리에 걸치는 획만 같은 순서로 다시 그린다(그 자리의 결과는
   * 전체를 다시 그린 것과 같다). 옮기는 중인 획은 빼고, 지워질 획은 흐리게 그린다.
   */
  const paintScene = (region: PixelRect) => {
    const { doc, pixelScale, hiddenLayers, highlightLayer } = latest.current
    const ink = inkCanvasRef.current?.getContext('2d')
    if (!ink) return
    const color = colorCanvasRef.current?.getContext('2d')
    const layers = readLayers(doc)
    const moved = shownMove.current
    const doomed = shownDoomed.current
    const inRegion = scene.current.within(fromPixelRect(region, pixelScale))
    const strokes = moved ? inRegion.filter((s) => !moved.ids.has(s.id)) : inRegion
    for (const c of color ? [ink, color] : [ink]) {
      c.save()
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.beginPath()
      c.rect(region.x, region.y, region.width, region.height)
      c.clip()
      c.clearRect(region.x, region.y, region.width, region.height)
    }
    // 색 캔버스: 채색 획(숨긴 레이어 0, 레이어 불투명도·강조 흐림·지우개 미리보기만 반영)
    if (color) {
      paintColorStrokes(color, strokes.filter(isColorStroke), pixelScale, (s) => {
        const a = layerAlpha(s, layers)
        return doomed?.has(s.id) ? a * ERASE_PREVIEW_ALPHA : a
      })
      color.restore()
    }
    // 지우개를 올려 둔 자리에서 지워질 획은 따로 흐리게 그린다(점선 상자는 위 캔버스에)
    const kept = doomed ? strokes.filter((s) => !doomed.has(s.id)) : strokes
    paintLayers(ink, highlightPlan(layerPlan(kept, layers, hiddenLayers), highlightLayer), pixelScale, { region })
    if (doomed) {
      const faded = layerPlan(
        strokes.filter((s) => doomed.has(s.id)),
        layers,
        hiddenLayers,
      ).map((item) => ({ ...item, layer: { ...item.layer, opacity: item.layer.opacity * ERASE_PREVIEW_ALPHA } }))
      paintLayers(ink, faded, pixelScale, { region })
    }
    ink.restore()
  }

  /** 레이어 불투명도·숨김·강조 흐림을 반영한 채색 획의 알파 */
  const layerAlpha = (s: Stroke, layers: Layer[]) => {
    const { hiddenLayers, highlightLayer } = latest.current
    const id = layerOf(s, layers)
    if (hiddenLayers?.has(id)) return 0
    const a = layers.find((l) => l.id === id)?.opacity ?? 1
    return highlightLayer && id !== highlightLayer ? a * DIM : a
  }

  /** 옮길 획들을 한 장 그림으로(획 범위 크기, 너무 크면 해상도를 낮춘다) */
  const buildSprite = (ids: Set<string>) => {
    const { doc, pixelScale, hiddenLayers, highlightLayer } = latest.current
    const rect = scene.current.boundsOf(ids)
    if (!rect) return null
    const k = Math.min(pixelScale, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, rect.width * rect.height)))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(rect.width * k))
    canvas.height = Math.max(1, Math.ceil(rect.height * k))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const layers = readLayers(doc)
    // 그림 왼쪽 위가 원점이 되게 점을 옮겨 그린다(끌기를 시작할 때 한 번)
    const shift: Matrix = [1, 0, 0, 1, -rect.x, -rect.y]
    const strokes = [...ids].flatMap((id) => {
      const st = scene.current.get(id)
      return st ? [{ ...st, points: transformPoints(st.points, shift) }] : []
    })
    paintColorStrokes(ctx, strokes.filter(isColorStroke), k, (s) => layerAlpha(s, layers))
    paintLayers(ctx, highlightPlan(layerPlan(strokes, layers, hiddenLayers), highlightLayer), k)
    return { canvas, rect }
  }

  /** 지금 보이는 곳에 가까운 칸부터 그리도록 캔버스를 칸으로 나눈다 */
  const tilesOf = (w: number, h: number): PixelRect[] => {
    const frame = frameRef.current?.getBoundingClientRect()
    const vp = viewportRef.current?.getBoundingClientRect()
    const k = w / (PAGE_WIDTH * scaleRef.current)
    const center = frame && vp ? clientToPage(viewRef.current, (vp.left + vp.right) / 2, (vp.top + vp.bottom) / 2, frame, scaleRef.current) : null
    const cx = center ? center.x * scaleRef.current * k : w / 2
    const cy = center ? center.y * scaleRef.current * k : h / 2
    const tiles: PixelRect[] = []
    for (let y = 0; y < h; y += TILE_PX)
      for (let x = 0; x < w; x += TILE_PX) tiles.push({ x, y, width: Math.min(TILE_PX, w - x), height: Math.min(TILE_PX, h - y) })
    const dist = (t: PixelRect) => Math.hypot(t.x + t.width / 2 - cx, t.y + t.height / 2 - cy)
    return tiles.sort((a, b) => dist(a) - dist(b))
  }

  /**
   * 전체 다시 그리기를 시작한다. 캔버스 크기가 바뀌었으면 전 그림을 늘려 깔아 두고(빈 화면이 번쩍이지 않게),
   * 모든 칸을 다시 그릴 차례에 넣는다. 칸은 프레임마다 시간 안에서 그려 화면이 멈추지 않는다.
   */
  const startFull = (rescan: boolean) => {
    const { doc, canvasW, canvasH, editPreview } = latest.current
    const preview = editPreview?.move
    const eraseTargets = editPreview?.eraseTargets
    if (rescan) scene.current.reset(readStrokes(doc))
    shownMove.current = preview ? { ids: new Set(preview.ids), m: preview.m } : null
    moveSprite.current = shownMove.current ? buildSprite(shownMove.current.ids) : null
    shownDoomed.current = eraseTargets?.length ? new Set(eraseTargets) : null
    for (const c of [inkCanvasRef.current, colorCanvasRef.current]) {
      if (!c || (c.width === canvasW && c.height === canvasH)) continue
      const old = c.width > 0 && c.height > 0 ? document.createElement('canvas') : null
      if (old) {
        old.width = c.width
        old.height = c.height
        old.getContext('2d')?.drawImage(c, 0, 0)
      }
      c.width = canvasW
      c.height = canvasH
      if (old) c.getContext('2d')?.drawImage(old, 0, 0, canvasW, canvasH)
    }
    pending.current.tiles = tilesOf(canvasW, canvasH)
    painted.current = null
  }

  /** 문서·미리보기 변화를 모아 한 프레임에 한 번 그린다 */
  const flush = () => {
    const job = pending.current
    job.frame = 0
    const { doc, pixelScale, editPreview, hiddenLayers, highlightLayer } = latest.current
    const preview = editPreview?.move
    const eraseTargets = editPreview?.eraseTargets
    const changes = job.changes
    job.changes = new Map()
    const canvas = inkCanvasRef.current
    if (!canvas) return
    // 한꺼번에 많이 바뀌었으면(처음 받아 올 때 등) 하나씩 덧그리지 않고 전체를 칸으로 나눠 그린다
    if (job.full || changes.size > BULK_CHANGES) {
      startFull(job.rescan || changes.size > 0)
      job.full = false
      job.rescan = false
      job.top = true
    } else {
      const nextMove = preview ? { ids: new Set(preview.ids), m: preview.m } : null
      const nextDoomed = eraseTargets?.length ? new Set(eraseTargets) : null
      const map = strokesMap(doc)
      let dirty: Rect | null = null
      const added: Stroke[] = []
      // 바뀐 획: 지우거나 고친 획은 전 자리와 새 자리를 다시 그린다. 더한 획은 덧그릴 수 있으면 덧그린다.
      for (const [id, kind] of changes) {
        dirty = union(dirty, scene.current.boundsOf([id]))
        const m = kind === 'delete' ? undefined : map.get(id)
        if (!m) {
          scene.current.delete(id)
          continue
        }
        const st = readStroke(id, m)
        scene.current.set(st)
        if (kind === 'add') added.push(st)
        else dirty = union(dirty, scene.current.boundsOf([id]))
      }
      // 옮기기: 시작하면 원래 자리에서 빼고 그림 한 장으로, 끝나면 원래 자리에 되돌린다(놓았으면 문서 변화가 새 자리를 그린다).
      // 끄는 동안에는 위 캔버스의 그림만 옮긴다.
      const prevMove = shownMove.current
      if (prevMove !== nextMove) {
        const sameIds = !!prevMove && !!nextMove && prevMove.ids.size === nextMove.ids.size && [...nextMove.ids].every((id) => prevMove.ids.has(id))
        shownMove.current = nextMove
        if (!sameIds) {
          if (prevMove) dirty = union(dirty, scene.current.boundsOf(prevMove.ids))
          if (nextMove) dirty = union(dirty, scene.current.boundsOf(nextMove.ids))
          moveSprite.current = nextMove ? buildSprite(nextMove.ids) : null
        }
        job.top = true
      }
      const prevDoomed = shownDoomed.current
      if ((prevDoomed?.size ?? 0) !== (nextDoomed?.size ?? 0) || [...(nextDoomed ?? [])].some((id) => !prevDoomed?.has(id))) {
        dirty = union(dirty, scene.current.boundsOf([...(prevDoomed ?? []), ...(nextDoomed ?? [])]))
        job.top = true
      }
      shownDoomed.current = nextDoomed
      // 새 획 덧그리기: 미리보기·강조가 없고, 맨 위 순서의 불투명한 펜이면 잉크 캔버스에, 채색은 색 캔버스에 그대로 얹는다
      const quiet = !shownMove.current && !shownDoomed.current && !highlightLayer
      if (added.length) {
        const layers = readLayers(doc)
        const color = colorCanvasRef.current?.getContext('2d')
        const paints = added.filter(isColorStroke)
        const pens = added.filter((s) => s.tool !== 'paint')
        if (paints.length && quiet && color) paintColorStrokes(color, paints, pixelScale, (s) => layerAlpha(s, layers))
        else dirty = union(dirty, scene.current.boundsOf(paints.map((s) => s.id)))
        const plan = quiet && painted.current && pens.length ? appendPlan(painted.current, pens, layers, hiddenLayers) : null
        const ink = canvas.getContext('2d')
        if (plan && ink) {
          paintStrokes(ink, plan.strokes, pixelScale)
          painted.current = plan.painted
        } else if (pens.length) dirty = union(dirty, scene.current.boundsOf(pens.map((s) => s.id)))
      }
      const region = dirty && toPixelRect(dirty, pixelScale, canvas.width, canvas.height)
      if (region) paintScene(region)
      if (changes.size) job.top = true
    }
    // 덧그릴 수 있게 맨 위 획 기록을 둔다(미리보기·강조 중에는 덧그리지 않는다)
    const quiet = !shownMove.current && !shownDoomed.current && !highlightLayer
    if (!quiet) painted.current = null
    else if (!painted.current) painted.current = paintedOf(scene.current.all(), readLayers(doc), hiddenLayers)
    // 전체 다시 그리기의 남은 칸: 이번 프레임에 시간 안에서 그린다(적어도 한 칸)
    if (job.tiles.length) {
      const start = performance.now()
      do paintScene(job.tiles.shift()!)
      while (job.tiles.length && performance.now() - start < TILE_BUDGET_MS)
      if (job.tiles.length) schedule()
    }
    // 다 그린 획 수(시험이 기록의 「획 n개」와 대조한다, #443-7)
    if (!job.tiles.length) canvas.dataset.strokes = String(scene.current.drawnCount())
    if (job.top) {
      job.top = false
      paintTop()
    }
  }
  const flushRef = useRef(flush)
  flushRef.current = flush
  const schedule = useCallback(() => {
    const job = pending.current
    if (!job.frame) job.frame = requestAnimationFrame(() => flushRef.current())
  }, [])

  // 문서 변화: 바뀐 획만 적어 두고 다음 프레임에 그 자리만 그린다. 레이어가 바뀌면 전체.
  useEffect(() => {
    const strokes = strokesMap(doc)
    const layers = layersMap(doc)
    const job = pending.current
    job.full = true
    job.rescan = true
    schedule()
    const onStrokes = (events: Y.YEvent<Y.Map<unknown>>[]) => {
      for (const ev of events) {
        if (ev.target !== strokes) {
          // 획 하나의 값이 바뀌었다(옮기기·크기 바꾸기 등)
          const id = ev.path[0]
          if (typeof id === 'string' && job.changes.get(id) !== 'add') job.changes.set(id, 'update')
          continue
        }
        for (const [id, change] of ev.changes.keys) {
          const before = job.changes.get(id)
          if (change.action === 'delete') job.changes.set(id, 'delete')
          else if (change.action === 'add') job.changes.set(id, before === 'delete' ? 'update' : 'add')
          else if (before !== 'add') job.changes.set(id, 'update')
        }
      }
      schedule()
    }
    const onLayers = () => {
      job.full = true
      schedule()
    }
    strokes.observeDeep(onStrokes)
    layers.observe(onLayers)
    return () => {
      strokes.unobserveDeep(onStrokes)
      layers.unobserve(onLayers)
      cancelAnimationFrame(job.frame)
      job.frame = 0
    }
  }, [doc, schedule])

  // 배율(캔버스 크기)·숨긴 레이어·강조가 바뀌면 전체를 다시 그린다
  useEffect(() => {
    pending.current.full = true
    schedule()
  }, [pixelScale, hiddenLayers, highlightLayer, schedule])

  // 미리보기(옮기는 중·지워질 획·선택 상자)가 바뀌면 그 자리와 위 캔버스만
  useEffect(() => {
    if (!editPreview) return
    return editPreview.subscribe(() => {
      pending.current.top = true
      schedule()
    })
  }, [editPreview, schedule])

  // 선택 상자·손잡이 등은 위 캔버스에만 그린다
  useEffect(() => {
    pending.current.top = true
    schedule()
  }, [overlay, scale, eraserRadius, schedule])

  /**
   * 위(라이브) 캔버스: 지워질 획의 점선 상자, 강조한 레이어 이름표, 선택 상자·손잡이(overlay), 긋는 중인 획.
   * 잉크 캔버스와 따로 두어 이것들이 바뀌어도 획 1만 개를 다시 그리지 않는다.
   */
  const paintTop = () => {
    const canvas = liveCanvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const { pixelScale, scale, highlightLayer, overlay, eraserRadius, doc } = latest.current
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0)
    const doomed = shownDoomed.current
    if (doomed) {
      const strokes = [...doomed].flatMap((id) => scene.current.get(id) ?? [])
      paintEraseOutlines(ctx, strokes, scale, pixelScale, eraserRadius ?? 10)
      ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0)
    }
    if (highlightLayer) {
      const layers = readLayers(doc)
      const target = layers.find((l) => l.id === highlightLayer)
      if (target) {
        const box = unionRect(scene.current.all().filter((s) => layerOf(s, layers) === target.id).map(strokeBounds))
        paintLayerTag(ctx, box, target.name, scale)
        ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0)
      }
    }
    const sprite = moveSprite.current
    const moving = shownMove.current
    if (sprite && moving) {
      ctx.save()
      ctx.transform(...moving.m)
      ctx.drawImage(sprite.canvas, sprite.rect.x, sprite.rect.y, sprite.rect.width, sprite.rect.height)
      ctx.restore()
    }
    if (overlay) {
      overlay(ctx)
      ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0)
    }
    const s = drawing.current
    if (!s) return
    // 닫힌 도형을 그리는 중이면 채움도 미리 보인다(라이브 캔버스는 보통 합성이라 대략의 모양)
    if (tool === 'shape' && shapeFill > 0 && closedShape(shape) && !curve.current) {
      ctx.globalAlpha = shapeFill * 0.9
      ctx.fillStyle = s.color
      ctx.fill(fillPath(s))
      ctx.globalAlpha = 1
    }
    if (s.tool === 'highlighter') ctx.globalAlpha = 0.45
    else if (s.tool === 'paint') {
      // 라이브 캔버스는 CSS multiply(data-blend)로 종이·잉크와 섞인다. 불투명도·번짐만 여기서.
      ctx.globalAlpha = paintOpacity(s)
      const r = softRadius(s)
      if (r) ctx.filter = `blur(${r * pixelScale}px)`
    }
    paintStroke(ctx, s)
    ctx.filter = 'none'
    ctx.globalAlpha = 1
    const c = curve.current
    if (c) paintCurveMarks(ctx, c.controls, curveNearFirst.current, scale)
  }
  const paintTopRef = useRef(paintTop)
  paintTopRef.current = paintTop
  const paintLive = useCallback(() => paintTopRef.current(), [])

  /** 지우개 동그라미를 장 좌표 p(없으면 숨김)에 둔다. 화면에서 너무 작아지지 않게 최소 크기를 둔다. */
  function placeRing(p: Point | null) {
    const el = ringRef.current
    if (!el) return
    if (!p || !eraserRadius) {
      el.style.display = 'none'
      return
    }
    const r = Math.max(eraserRadius * scale, 5)
    el.style.display = 'block'
    el.style.width = el.style.height = `${r * 2}px`
    el.style.transform = `translate(${p.x * scale - r}px, ${p.y * scale - r}px)`
  }

  /**
   * 지면 한 점의 합성 색: 종이 바탕 → 색 캔버스(multiply) → 잉크 캔버스(보통 합성). 화면에 보이는 색과 거의 같다.
   * 캔버스를 읽을 수 없으면(시험 환경) 종이 바탕색.
   */
  function sampleColor(p: Point): string {
    const ground = paperPalette(paper.color).ground
    const hex = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')
    const parse = (c: string) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]
    let rgb = parse(ground)
    const read = (canvas: HTMLCanvasElement | null) => {
      try {
        const d = canvas?.getContext('2d')?.getImageData(Math.floor(p.x * pixelScale), Math.floor(p.y * pixelScale), 1, 1).data
        return d && d.length >= 4 ? [d[0], d[1], d[2], d[3] / 255] : null
      } catch {
        return null
      }
    }
    const color = read(colorCanvasRef.current)
    if (color) rgb = rgb.map((v, i) => v * (1 - color[3]) + ((v * color[i]) / 255) * color[3])
    const ink = read(inkCanvasRef.current)
    if (ink) rgb = rgb.map((v, i) => v * (1 - ink[3]) + ink[i] * ink[3])
    return `#${rgb.map(hex).join('')}`
  }

  function pagePoint(e: PointerEvent<HTMLDivElement>): Point {
    const rect = frameRef.current!.getBoundingClientRect()
    return clampToPage(clientToPage(view, e.clientX, e.clientY, rect, scale))
  }

  /**
   * 지우개에 이번 이동의 점을 모두 넘긴다. 브라우저가 한 프레임의 이동을 한 이벤트로 합치므로(coalesced),
   * 마지막 점만 넘기면 빠르게 두른 올가미·문지른 길이 거칠어진다.
   */
  function eraseMove(target: PointerTool | undefined, p: Point, e: PointerEvent<HTMLDivElement>) {
    const events = e.nativeEvent.getCoalescedEvents?.() ?? []
    if (events.length <= 1 || !target?.move) {
      target?.move?.(p, e)
      return
    }
    const rect = frameRef.current!.getBoundingClientRect()
    for (const ev of events) target.move(clampToPage(clientToPage(view, ev.clientX, ev.clientY, rect, scale)), e)
  }

  /** 점의 필압 값. 필압을 끄면 고정값, 만년필을 필압 없는 입력으로 쓰면 속도로 만든다. */
  function pressure(e: PressureSample, q: Point): number {
    const real = e.pointerType !== 'mouse' && e.pressure !== 0
    let value = 0.5
    if (!pressureOn) value = 0.5
    else if (real && (e.pointerType === 'pen' || brush !== 'fountain')) value = round(e.pressure)
    else if (tool === 'pen' && brush === 'fountain') {
      const last = lastSample.current
      value = last ? fountainPressure(last.p, Math.hypot(q.x - last.x, q.y - last.y), e.timeStamp - last.t) : 0.6
    }
    lastSample.current = { x: q.x, y: q.y, t: e.timeStamp, p: value }
    return value
  }

  /** 지금 레이어에 그릴 수 있는지. 못 그리면 이유를 알린다. */
  function canDrawHere(): boolean {
    if (layer && !canDrawOn(readLayers(doc), layer)) {
      onDrawBlocked?.('locked')
      return false
    }
    if (layer && hiddenLayers?.has(layer)) {
      // 숨긴 레이어에 그리면 손을 떼는 순간 내 화면에서 사라진다
      onDrawBlocked?.('hidden')
      return false
    }
    return true
  }

  /** 도형 획: 지금 펜 종류·색·굵기로, 필압과 상관없이 굵기가 일정하게 */
  function shapeStroke(): Stroke {
    return {
      id: newId(),
      tool: 'pen',
      color: ink,
      width: strokeWidth('pen', widthLevel, customWidth),
      points: [],
      author,
      createdAt: Date.now(),
      ...(brush ? { brush } : {}),
      steady: true,
      ...(layer ? { layer } : {}),
    }
  }

  /** p가 첫 점 닫기 자리에 있는지(점이 셋 이상일 때만 닫을 수 있다) */
  function nearFirst(c: { controls: Point[] }, p: Point | null): boolean {
    const first = c.controls[0]
    return !!p && c.controls.length >= 3 && Math.hypot(p.x - first.x, p.y - first.y) * scale <= CURVE_SNAP_PX
  }

  /**
   * 곡선 미리보기: 찍은 점들(+ 다음 점 자리)을 지나는 곡선. 다음 점이 첫 점 닫기 자리면 닫힌 모양을 보여 준다.
   * next를 기억해 두어 점을 되돌린 뒤에도 같은 자리로 다시 그린다.
   */
  function showCurve(next: Point | null) {
    const c = curve.current
    const s = drawing.current
    if (!c || !s) return
    curveHover.current = next
    curveNearFirst.current = nearFirst(c, next)
    s.points = curveNearFirst.current
      ? curvePoints(c.controls, true)
      : curvePoints(next ? [...c.controls, next] : c.controls, false)
    paintLive()
  }

  /** 곡선 점 찍기. 두 번 누르면 끝내고, 점이 셋 이상일 때 첫 점을 누르면 닫는다. */
  function curveDown(p: Point, t: number) {
    const c = curve.current
    if (!c) {
      curve.current = { controls: [p], last: { x: p.x, y: p.y, t } }
      drawing.current = shapeStroke()
      setCurveCount(1)
      onCurveChange?.(1)
      showCurve(null)
      return
    }
    const near = (q: Point) => Math.hypot(p.x - q.x, p.y - q.y) * scale <= CURVE_SNAP_PX
    if (nearFirst(c, p)) return finishCurve(true)
    if (t - c.last.t < DOUBLE_TAP_MS && near(c.last)) return finishCurve(false)
    c.controls.push(p)
    c.last = { x: p.x, y: p.y, t }
    setCurveCount(c.controls.length)
    onCurveChange?.(c.controls.length)
    showCurve(null)
  }

  /** 곡선 중 되돌리기: 마지막으로 찍은 점만 지운다. 점이 하나뿐이면 곡선을 버린다. */
  function undoCurvePoint() {
    const c = curve.current
    if (!c) return
    c.controls.pop()
    if (c.controls.length === 0) return cancelCurve()
    const last = c.controls[c.controls.length - 1]
    // 되돌린 바로 뒤 그 자리를 누른 것이 두 번 누르기로 잡히지 않게 한다
    c.last = { x: last.x, y: last.y, t: -Infinity }
    setCurveCount(c.controls.length)
    onCurveChange?.(c.controls.length)
    showCurve(curveHover.current)
  }

  /** 곡선을 저장한다(점이 둘 이상일 때). closed면 첫 점으로 닫는다. */
  function finishCurve(closed: boolean) {
    const c = curve.current
    const s = drawing.current
    curve.current = null
    drawing.current = null
    activePointer.current = null
    curveNearFirst.current = false
    setCurveCount(0)
    onCurveChange?.(0)
    if (c && s && c.controls.length >= 2)
      addStroke(doc, { ...s, points: curvePoints(c.controls, closed), ...(closed && shapeFill > 0 ? { fill: shapeFill } : {}) }, origin)
    paintLive()
  }

  /** 곡선 바의 단추는 바와 함께 사라지므로 초점을 곡선 도구 단추(없으면 지면)에 두고 일을 한다 */
  function leaveCurveBar(action: () => void) {
    const toolButton = document.querySelector<HTMLElement>('[data-shape-tool]')
    if (toolButton) toolButton.focus()
    else focusSpot(viewportRef.current)
    action()
  }

  function cancelCurve() {
    curve.current = null
    drawing.current = null
    activePointer.current = null
    curveNearFirst.current = false
    setCurveCount(0)
    onCurveChange?.(0)
    paintLive()
  }
  // 최신 함수를 효과·바깥(되돌리기 버튼)에서 부르기 위해 둔다
  const curveActions = useRef({ finishCurve, cancelCurve, undoCurvePoint, leaveCurveBar })
  curveActions.current = { finishCurve, cancelCurve, undoCurvePoint, leaveCurveBar }
  useEffect(() => {
    if (!curveControl) return
    curveControl.current = { undoPoint: () => curveActions.current.undoCurvePoint() }
    return () => {
      curveControl.current = null
    }
  }, [curveControl])

  // 곡선 중: Enter로 끝내고 Esc로 취소한다. 글 상자에 쓰는 중이면 그대로 둔다. Enter는 누를 수 있는 요소 위에서는
  // 그 요소의 것이고, Esc는 열린 창이 있으면 창의 것이다
  useEffect(() => {
    if (curveCount === 0) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el?.closest('input, textarea, [contenteditable="true"]')) return
      if (e.key === 'Enter' && !isPressable(el)) curveActions.current.finishCurve(false)
      else if (e.key === 'Escape' && !document.querySelector('[role="dialog"], [role="alertdialog"]')) {
        const { cancelCurve, leaveCurveBar } = curveActions.current
        if (el?.closest('.curve-bar')) leaveCurveBar(cancelCurve)
        else cancelCurve()
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [curveCount])

  // 도구·도형을 바꾸면 찍던 곡선은 그대로 마무리한다(점이 하나뿐이면 버린다)
  useEffect(() => () => {
    if (curve.current) curveActions.current.finishCurve(false)
  }, [tool, shape])

  // 끌던 중 Esc·되돌리기 단축키: 되돌리기나 집중 모드 나가기 대신 지금 하던 것(지우개·옮기기·긋던 획)을 거둔다.
  // 캡처 단계에서 잡아 전파를 끊으므로 NotePage의 되돌리기·Esc 처리는 끌던 중에는 돌지 않는다. 곡선은 제 처리(Enter·Esc)가 있다.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (activePointer.current === null || curve.current) return
      const el = e.target instanceof Element ? e.target : null
      if (el?.closest('input, textarea, [contenteditable="true"]')) return
      const undoKey = matches(getKeymap(), 'undo', e)
      if (e.key !== 'Escape' && !undoKey) return
      e.preventDefault()
      e.stopPropagation()
      gestureActions.current.cancelGesture()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  /**
   * 하던 동작을 거둔다(두 번째 손가락이 닿았거나 Esc·Ctrl+Z). 막 시작한 획은 버리고, 거두기(cancel)를 아는 도구는
   * 그것으로, 모르는 도구는 그 자리에서 끝낸다(포인터 이벤트가 있을 때만).
   */
  function cancelGesture(e?: PointerEvent<HTMLDivElement>) {
    touchGrab.current = false
    if (activePointer.current === null) return
    activePointer.current = null
    if (penErasing.current) {
      penErasing.current = false
      penEraserTool?.cancel?.()
      return
    }
    if (curve.current) {
      // 곡선: 이번에 찍은 점만 버리고 이어 찍을 수 있게 둔다
      undoCurvePoint()
      return
    }
    if (drawing.current) {
      drawing.current = null
      paintLive()
      return
    }
    if (pointerTool?.cancel) {
      pointerTool.cancel()
      return
    }
    const c = lastClient.current
    const frame = frameRef.current
    if (e && c && frame) pointerTool?.up?.(clampToPage(clientToPage(view, c.x, c.y, frame.getBoundingClientRect(), scale)), e)
  }
  // 최신 함수를 키 효과에서 부르기 위해 둔다
  const gestureActions = useRef({ cancelGesture })
  gestureActions.current = { cancelGesture }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    closingPen.current = false
    if (e.pointerType === 'mouse' && isPanButton(e.button, spaceHeld)) {
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
      return
    }
    // 펜 지우개 버튼: 누르고 닿으면 button 5(buttons에 32). 다른 버튼(오른쪽 등)은 그리지 않는다
    const penButton = e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0)
    if (readOnly || (e.button > 0 && !penButton)) return
    if (e.pointerType === 'pen' && !penSeen.current) {
      penSeen.current = true
      onPenSeen?.()
    }
    if (e.pointerType === 'touch') {
      const pan = touchPan.current
      const vp = viewportRef.current
      const frame = frameRef.current
      // 손잡이 위의 손가락도 같은 판정을 읽고 끌기를 시작하지 않는다(#357)
      if (pan.down(e.pointerId, e.clientX, e.clientY, pressAction(e.pointerType, fingerScrolls, 'paper') === 'pan')) {
        cancelGesture(e)
        // 첫 손가락을 잡은 글 상자 등이 끌기를 거두게 한다(그 요소는 stopPropagation 없이 손가락을 우리에게도 알렸다)
        frame?.dispatchEvent(new Event(PAN_START_EVENT))
      }
      if (pan.active && vp && frame && !pinch.current && !viewLocked) {
        const r = frame.getBoundingClientRect()
        pinch.current = {
          scale: scaleRef.current,
          frameLeft: r.left,
          frameTop: r.top,
          scrollLeft: vp.scrollLeft,
          scrollTop: vp.scrollTop,
          target: null,
          anchor: null,
          raf: 0,
        }
      }
      if (pan.active) {
        e.currentTarget.setPointerCapture(e.pointerId)
        e.preventDefault()
        return
      }
    }
    // 글 상자 같은 DOM 위에서 누른 건 그 요소가 처리한다. 그 요소가 지면으로 넘긴 누름(마우스로 누른 폭 손잡이 넓힌 영역, #383)은 지면 도구가 맡는다
    if ((e.target as HTMLElement).closest('[data-page-ui]') && !passedToPaper(e.nativeEvent)) return
    if (activePointer.current !== null) return
    // 지면을 누르면 초점도 지면으로: 아래에서 pointerdown을 막으면 초점이 도구 단추에 남아 Enter·Space가 그 단추를 누른다
    if (isPressable(document.activeElement)) focusSpot(viewportRef.current)
    // 열린 팝오버를 닫는 누르기는 닫기만 한다(#206). 손가락 이동·확대와 화면 끌기는 위에서 이미 처리했다.
    if (closesPopover(e.nativeEvent)) {
      e.preventDefault()
      closingPen.current = e.pointerType === 'pen'
      return
    }
    lastClient.current = { x: e.clientX, y: e.clientY }
    const p = pagePoint(e)
    if (picking) {
      // 스포이트: 그리지 않고 색만 집는다
      e.preventDefault()
      onPick?.(sampleColor(p))
      return
    }
    placeRing(p)
    onGestureStart?.()
    if (penButton) {
      // 지금 도구와 상관없이 고른 지우개 방식으로 지운다(그리던 곡선 점 등은 건드리지 않는다)
      if (penEraserTool?.down?.(p, e)) {
        e.currentTarget.setPointerCapture(e.pointerId)
        activePointer.current = e.pointerId
        penErasing.current = true
        e.preventDefault()
      }
      return
    }
    if (tool === 'shape') {
      if (!curve.current && !canDrawHere()) return
      e.currentTarget.setPointerCapture(e.pointerId)
      activePointer.current = e.pointerId
      e.preventDefault()
      if (shape === 'curve') {
        curveDown(p, e.timeStamp)
        return
      }
      shapeStart.current = p
      drawing.current = { ...shapeStroke(), points: densify([p]) }
      paintLive()
      return
    }
    if (inkTool(tool)) {
      if (!canDrawHere()) return
      e.currentTarget.setPointerCapture(e.pointerId)
      startInk(tool, p, e.pointerId, e)
      e.preventDefault()
      return
    }
    if (pointerTool?.down?.(p, e)) {
      e.currentTarget.setPointerCapture(e.pointerId)
      activePointer.current = e.pointerId
      e.preventDefault()
      // 고른 묶음·획·글 상자를 잡은 손가락은 스크롤이 아니라 옮기기다(touch-action은 이미 시작된 제스처에 듣지 않는다)
      if (e.pointerType !== 'mouse' && pointerTool.grabbing?.()) touchGrab.current = true
    }
  }

  function onMove(e: PointerEvent<HTMLDivElement>) {
    const dragging = pan.current
    if (dragging && e.pointerId === dragging.id) {
      const el = viewportRef.current
      if (el) {
        el.scrollLeft -= e.clientX - dragging.x
        el.scrollTop -= e.clientY - dragging.y
      }
      dragging.x = e.clientX
      dragging.y = e.clientY
      return
    }
    if (e.pointerType === 'touch') {
      const d = touchPan.current.move(e.pointerId, e.clientX, e.clientY)
      if (touchPan.current.active) {
        if (viewLocked) return
        if (d) panBy(-d.dx, -d.dy)
        // 거리 판정은 프레임마다 한 번(previewPinch에서, 두 손가락이 모두 갱신된 뒤)
        const pz = pinch.current
        if (d && onZoom && pz && !pz.raf) pz.raf = requestAnimationFrame(previewPinch)
        return
      }
    }
    if (activePointer.current !== null && e.pointerId !== activePointer.current) return
    lastClient.current = { x: e.clientX, y: e.clientY }
    const p = pagePoint(e)
    onPointerMove?.(p)
    placeRing(p)
    if (penErasing.current) {
      eraseMove(penEraserTool, p, e)
      return
    }
    if (tool === 'shape') {
      const c = curve.current
      if (c) {
        // 누른 채 끌면 방금 찍은 점을 옮기고, 올려만 두면 다음 점 자리를 미리 보여 준다
        if (activePointer.current !== null) c.controls[c.controls.length - 1] = p
        showCurve(activePointer.current !== null ? null : p)
        return
      }
      const s = drawing.current
      const start = shapeStart.current
      if (s && start && shape !== 'curve') {
        s.points = shapePoints(shape, start, p, e.shiftKey)
        paintLive()
      }
      return
    }
    const s = drawing.current
    if (s) {
      const events = e.nativeEvent.getCoalescedEvents?.() ?? []
      extendInk(s, p, e.shiftKey, events.length ? events : [e.nativeEvent])
      return
    }
    if (activePointer.current === null) updateHover(p)
    else if (tool === 'eraser') eraseMove(pointerTool, p, e)
    else pointerTool?.move?.(p, e)
  }

  /** 펜·형광펜·채색 획을 시작한다. id는 이 획을 맡은 포인터(펜슬 터치로 긋는 획은 STYLUS_POINTER). */
  function startInk(tool: InkTool, p: Point, id: number, sample: PressureSample) {
    activePointer.current = id
    lastSample.current = null
    straight.current = null
    rawInk.current = []
    drawing.current = {
      id: newId(),
      tool,
      color: ink,
      width: tool === 'paint' ? paintWidth : strokeWidth(tool, widthLevel, customWidth),
      points: [round(p.x), round(p.y), pressure(sample, p)],
      author,
      createdAt: Date.now(),
      ...(tool === 'pen' && brush ? { brush } : {}),
      ...(tool === 'pen' && !pressureOn ? { steady: true } : {}),
      ...(tool === 'paint' ? { opacity: paintAlpha, ...(paintSoft ? { soft: true } : {}) } : {}),
      ...(layer ? { layer } : {}),
    }
    rawInk.current = drawing.current.points.slice()
    paintLive()
  }

  /** 긋던 획에 점을 잇는다. p는 마지막 표본의 장 좌표. */
  function extendInk(s: Stroke, p: Point, shift: boolean, samples: (PressureSample & ClientPoint)[]) {
    // Shift를 누르면(그리는 도중이라도) 시작점에서 지금 위치까지 직선으로 바꾸고, 손을 뗄 때까지 직선으로 둔다.
    if (shift || straight.current) {
      straight.current ??= { x: s.points[0], y: s.points[1], p: s.points[2] }
      const start = straight.current
      s.points = straightPoints(start, p, start.p)
      paintLive()
      return
    }
    const rect = frameRef.current!.getBoundingClientRect()
    const raw = rawInk.current
    const before = raw.length
    for (const ev of samples) {
      const q = clampToPage(clientToPage(view, ev.clientX, ev.clientY, rect, scale))
      raw.push(round(q.x), round(q.y), pressure(ev, q))
    }
    // 화면 정수 픽셀로 잘린 좌표의 계단을 편다(inkSmooth.ts). 새 점 근처의 끝부분만 다시 고른다.
    const from = Math.min(smoothTailFrom(raw, 1 / scale), before / 3)
    const smooth = smoothPoints(raw, 1 / scale, from)
    s.points.length = raw.length
    for (let i = from * 3; i < raw.length; i += 3) {
      s.points[i] = round(smooth[i])
      s.points[i + 1] = round(smooth[i + 1])
      s.points[i + 2] = raw[i + 2]
    }
    paintLive()
  }

  /** 다 그은 획을 문서에 남기기 전에 점 전체를 한 번 고른다(직선은 그대로) */
  function finishInk(s: Stroke) {
    const raw = rawInk.current
    rawInk.current = []
    if (straight.current || raw.length !== s.points.length) return
    const smooth = smoothPoints(raw, 1 / scale)
    for (let i = 0; i < raw.length; i += 3) {
      s.points[i] = round(smooth[i])
      s.points[i + 1] = round(smooth[i + 1])
    }
  }

  // 펜슬 터치로 획 긋기. iPadOS Safari는 펜슬로 빠르게 이어 그으면 다음 획의 pointerdown을 빠뜨린다(터치 이벤트는 온다).
  // 포인터 이벤트가 그 획을 아직 받지 않았을 때만 터치 이벤트로 긋는다. 터치가 먼저 잡으면 그 획의 포인터 이벤트는
  // activePointer가 달라 쉰다(어느 쪽이 먼저 와도 한 획은 한 길로만 그어진다).
  const stylusTouch = useRef<number | null>(null)
  // 팝오버를 닫는 데 쓴 펜 누르기: 같은 접촉의 touchstart로도 긋지 않는다
  const closingPen = useRef(false)
  function stylusPoint(t: Touch): Point {
    return clampToPage(clientToPage(view, t.clientX, t.clientY, frameRef.current!.getBoundingClientRect(), scale))
  }
  function stylusSample(t: Touch, e: TouchEvent): PressureSample & ClientPoint {
    return { clientX: t.clientX, clientY: t.clientY, pressure: t.force, pointerType: 'pen', timeStamp: e.timeStamp }
  }
  function onStylusStart(e: TouchEvent) {
    if (readOnly || picking || !inkTool(tool) || activePointer.current !== null) return
    const t = Array.from(e.changedTouches ?? []).find((t) => (t as Touch & { touchType?: string }).touchType === 'stylus')
    if (closingPen.current) {
      closingPen.current = false
      return
    }
    // 글 상자 같은 DOM 위에서 누른 건 그 요소가 처리한다
    if (!t || (e.target instanceof Element && e.target.closest('[data-page-ui]'))) return
    if (!canDrawHere()) return
    if (!penSeen.current) {
      penSeen.current = true
      onPenSeen?.()
    }
    lastClient.current = { x: t.clientX, y: t.clientY }
    const p = stylusPoint(t)
    placeRing(p)
    onGestureStart?.()
    stylusTouch.current = t.identifier
    startInk(tool, p, STYLUS_POINTER, stylusSample(t, e))
  }
  function onStylusMove(e: TouchEvent) {
    const t = Array.from(e.changedTouches ?? []).find((t) => t.identifier === stylusTouch.current)
    const s = drawing.current
    if (!t || !s || activePointer.current !== STYLUS_POINTER) return
    lastClient.current = { x: t.clientX, y: t.clientY }
    const p = stylusPoint(t)
    onPointerMove?.(p)
    placeRing(p)
    extendInk(s, p, e.shiftKey, [stylusSample(t, e)])
  }
  function onStylusEnd(e: TouchEvent) {
    if (!Array.from(e.changedTouches ?? []).some((t) => t.identifier === stylusTouch.current)) return
    stylusTouch.current = null
    // 그사이 두 번째 손가락 등으로 거뒀으면 남길 것이 없다
    if (activePointer.current !== STYLUS_POINTER) return
    activePointer.current = null
    const s = drawing.current
    drawing.current = null
    if (s) {
      finishInk(s)
      addStroke(doc, s, origin)
    }
    paintLive()
  }
  // 최신 함수를 터치 리스너에서 부르기 위해 둔다
  const stylusActions = useRef({ onStylusStart, onStylusMove, onStylusEnd })
  stylusActions.current = { onStylusStart, onStylusMove, onStylusEnd }

  /** 올려 둔 위치의 커서를 도구에게 묻는다. 바뀔 때만 다시 그린다. */
  function updateHover(p: Point | null) {
    if (!pointerTool?.hover) return
    const cursor = pointerTool.hover(p)
    if (hover.tool !== pointerTool || hover.cursor !== cursor) setHover({ tool: pointerTool, cursor })
  }

  function onUp(e: PointerEvent<HTMLDivElement>) {
    // touchstart는 pointerup보다 먼저 온다. 터치를 보내지 않는 브라우저에서는 표시를 여기서 거둔다.
    if (e.pointerType === 'pen') closingPen.current = false
    if (e.pointerType !== 'mouse') touchGrab.current = false
    if (pan.current?.id === e.pointerId) {
      pan.current = null
      return
    }
    if (e.pointerType === 'touch') {
      const fingers = touchPan.current.up(e.pointerId, undefined, e.type === 'pointercancel')
      if (pinch.current) commitPinch()
      if (fingers) onFingerTap?.(fingers)
    }
    if (e.pointerId !== activePointer.current) return
    activePointer.current = null
    if (penErasing.current) {
      penErasing.current = false
      penEraserTool?.up?.(pagePoint(e), e)
      return
    }
    if (tool === 'shape') {
      // 곡선은 점을 찍을 때마다 이어 가고, 끝낼 때 한 번에 저장한다
      if (curve.current) return
      const s = drawing.current
      const start = shapeStart.current
      drawing.current = null
      shapeStart.current = null
      // 거의 움직이지 않은 탭은 도형으로 남기지 않는다
      const p = pagePoint(e)
      if (s && start && Math.hypot(p.x - start.x, p.y - start.y) * scale >= 4)
        addStroke(doc, closedShape(shape) && shapeFill > 0 ? { ...s, fill: shapeFill } : s, origin)
      paintLive()
      return
    }
    const s = drawing.current
    if (s) {
      drawing.current = null
      finishInk(s)
      addStroke(doc, s, origin)
      paintLive()
      return
    }
    pointerTool?.up?.(pagePoint(e), e)
  }

  // 끄는 중(선택 이동·사각형 선택·지우개)에 스크롤하면 포인터 아래의 새 장 위치로 이어 간다.
  useEffect(() => {
    const onScroll = () => {
      const c = lastClient.current
      const frame = frameRef.current
      if (!c || !frame) return
      const p = clampToPage(clientToPage(view, c.x, c.y, frame.getBoundingClientRect(), scale))
      onPointerMove?.(p)
      if (activePointer.current !== null && !drawing.current) (penErasing.current ? penEraserTool : pointerTool)?.move?.(p)
    }
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => window.removeEventListener('scroll', onScroll, { capture: true })
  }, [scale, view, pointerTool, penEraserTool, onPointerMove])

  const width = PAGE_WIDTH * scale
  // 도구가 바뀌면 이전 도구의 커서는 버린다(같은 도구일 때만 쓴다)
  const hoverCursor = hover.tool === pointerTool ? hover.cursor : null
  const height = PAGE_HEIGHT * scale
  const shown = viewBox(view, width, height)
  const cursor =
    (spaceHeld ? 'grab' : null) ??
    hoverCursor ??
    (readOnly ? 'default' : tool === 'text' ? 'text' : tool === 'select' ? 'default' : eraserRadius ? 'none' : 'crosshair')

  // 지면에서 시작한 글자 선택·길게 누르기 메뉴를 막는다(글 상자 안은 그대로).
  // iPad 펜슬로 천천히 긋거나 잠깐 멈추면 Safari가 길게 누르기로 보고 '복사하기' 메뉴를 띄워 그리기를 가로챘다.
  useEffect(() => {
    const el = frameRef.current
    if (!el) return
    const block = (e: Event) => {
      const target = e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement
      // 글씨·선택 도구로 쓰는 글 상자(data-page-ui) 안의 편집기는 평소처럼 고르고 메뉴를 연다
      if (target?.closest('[data-page-ui]') && target.closest('[contenteditable="true"], [contenteditable=""], input, textarea'))
        return
      e.preventDefault()
    }
    // iOS Safari는 선택·돋보기·'복사하기'를 touchstart가 막혀야만 포기한다(포인터 이벤트를 막아도 소용없다).
    // 그리는 도구일 때만: 선택 도구는 손가락 스크롤(touch-action)을 써야 하고, 글씨 도구는 탭으로 상자를 만들어
    // 화면 키보드를 띄워야 한다. 글 상자 위는 글 편집을 위해 둔다.
    const blockTouch = (e: TouchEvent) => {
      if (readOnly || tool === 'select' || tool === 'text') return
      const target = e.target instanceof Element ? e.target : null
      if (target?.closest('[data-page-ui]')) return
      e.preventDefault()
    }
    el.addEventListener('selectstart', block)
    el.addEventListener('contextmenu', block)
    el.addEventListener('touchstart', blockTouch, { passive: false })
    return () => {
      el.removeEventListener('selectstart', block)
      el.removeEventListener('contextmenu', block)
      el.removeEventListener('touchstart', blockTouch)
    }
  }, [readOnly, tool])

  // 고른 것을 끄는 한 손가락은 브라우저 스크롤이 가져가지 못하게 한다. React 합성 이벤트는 passive라 막을 수 없어 직접 단다.
  // pointerdown이 touchstart보다 먼저 와서 touchGrab이 이미 정해져 있다. 두 손가락이 되면 풀려 스크롤·핀치가 된다.
  useEffect(() => {
    const el = frameRef.current
    if (!el) return
    const stop = (e: TouchEvent) => {
      if (touchGrab.current && e.touches.length === 1 && e.cancelable) e.preventDefault()
    }
    el.addEventListener('touchstart', stop, { passive: false })
    el.addEventListener('touchmove', stop, { passive: false })
    return () => {
      el.removeEventListener('touchstart', stop)
      el.removeEventListener('touchmove', stop)
    }
  }, [])

  useEffect(() => {
    const el = frameRef.current
    if (!el) return
    const start = (e: TouchEvent) => stylusActions.current.onStylusStart(e)
    const move = (e: TouchEvent) => stylusActions.current.onStylusMove(e)
    const end = (e: TouchEvent) => stylusActions.current.onStylusEnd(e)
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: true })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
    }
  }, [])

  return (
    <ViewContext.Provider value={view}>
    <FingerScrollsContext.Provider value={fingerScrolls}>
    {/* 넘치면 브라우저가 이 칸에 키보드 초점을 주고 화살표·PageUp/Down으로 움직인다. 화면 고정이면 움직이지 않는다.
        tabIndex는 주지 않는다: 넘치지 않을 때 빈 정지점이 생기고, 지면 누르기가 초점을 옮긴다(focusSpot과도 겹친다) */}
    <div
      ref={viewportRef}
      className="page-viewport"
      data-focus-fallback=""
      role="region"
      aria-label={viewLocked ? '종이' : '종이 — 화살표로 움직이기'}
      aria-describedby={readOnly ? undefined : drawHintId}
      style={viewLocked ? { overflow: 'hidden' } : undefined}
    >
      {!readOnly && (
        <p id={drawHintId} className="visually-hidden">
          키보드로는 그리거나 글 상자를 만들 수 없어요
        </p>
      )}
      <div
        ref={frameRef}
        className="page-frame"
        style={{ width: shown.width, height: shown.height, cursor, touchAction: readOnly || tool === 'select' ? 'pan-x pan-y' : 'none' }}
        data-picking={picking || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={() => {
          lastClient.current = null
          onPointerMove?.(null)
          placeRing(null)
          if (activePointer.current === null) updateHover(null)
        }}
      >
        <div className="page-stage" style={{ width, height, transform: isIdentityView(view) ? undefined : viewCss(view, width, height) }}>
          <div
            className="page-layer paper"
            style={{ width: PAGE_WIDTH, height: PAGE_HEIGHT, transform: `scale(${scale})`, ...paperStyle(paper, 1, paperImages) }}
          />
          {underlay && (
            <div className="page-layer photos" style={{ width: PAGE_WIDTH, height: PAGE_HEIGHT, transform: `scale(${scale})` }}>
              {underlay}
            </div>
          )}
          <canvas
            ref={colorCanvasRef}
            className="color-canvas"
            style={{ width, height }}
            aria-hidden="true"
          />
          <canvas
            ref={inkCanvasRef}
            style={{ width, height }}
            aria-hidden="true"
          />
          <canvas
            ref={liveCanvasRef}
            className="live-canvas"
            data-blend={tool === 'paint' ? 'multiply' : undefined}
            width={Math.round(width * dpr)}
            height={Math.round(height * dpr)}
            style={{ width, height }}
            aria-hidden="true"
          />
          <div className="page-layer" style={{ width: PAGE_WIDTH, height: PAGE_HEIGHT, transform: `scale(${scale})` }}>
            {children}
          </div>
          {eraserRadius ? <div ref={ringRef} className="eraser-ring" aria-hidden="true" /> : null}
        </div>
      </div>
      {curveCount > 0 && (
        <div className="curve-bar" role="toolbar" aria-label="곡선">
          <span>
            곡선 · 점 {curveCount}개
            <span className="curve-bar-hint"> · 두 번 누르면 끝 · 첫 점(고리)을 누르면 닫혀요 · Ctrl+Z로 점 지우기</span>
          </span>
          <button type="button" className="curve-bar-btn" onClick={() => leaveCurveBar(() => cancelCurve())}>
            취소
          </button>
          {curveCount >= 3 && (
            <button type="button" className="curve-bar-btn" onClick={() => leaveCurveBar(() => finishCurve(true))}>
              닫기
            </button>
          )}
          <button type="button" className="curve-bar-btn primary" disabled={curveCount < 2} onClick={() => leaveCurveBar(() => finishCurve(false))}>
            완료
          </button>
        </div>
      )}
    </div>
    </FingerScrollsContext.Provider>
    </ViewContext.Provider>
  )
}

/**
 * 곡선을 찍는 동안의 표시(장 좌표로 그린다, 화면에서 일정한 크기): 찍은 점마다 작은 점,
 * 점이 셋 이상이면 첫 점에 닫기 고리. 닫을 수 있는 자리에 올라가면 고리를 채운다.
 */
function paintCurveMarks(ctx: CanvasRenderingContext2D, controls: Point[], nearFirst: boolean, scale: number) {
  const px = (v: number) => v / scale
  ctx.save()
  ctx.fillStyle = '#2A47B0'
  for (const q of controls.slice(1)) {
    ctx.beginPath()
    ctx.arc(q.x, q.y, px(3.5), 0, Math.PI * 2)
    ctx.fill()
  }
  const first = controls[0]
  if (first) {
    ctx.beginPath()
    if (controls.length >= 3) {
      ctx.arc(first.x, first.y, px(nearFirst ? 11 : 9), 0, Math.PI * 2)
      ctx.lineWidth = px(2)
      ctx.strokeStyle = '#2A47B0'
      ctx.fillStyle = nearFirst ? 'rgba(42, 71, 176, 0.35)' : 'rgba(255, 255, 255, 0.85)'
      ctx.fill()
      ctx.stroke()
    } else {
      ctx.arc(first.x, first.y, px(3.5), 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

/** 지우개 미리보기에서 지워질 획을 흐리게 그리는 불투명도 */
const ERASE_PREVIEW_ALPHA = 0.3
/** 화면에서 이보다 작은 획(점 등)은 테두리가 지우개 동그라미에 가려 점선 동그라미를 더한다(px) */
const ERASE_SMALL_PX = 20

/**
 * 지워질 획마다 획 모양을 따라 빨간 테두리(화면에서 2px, 획에서 3px 띄움).
 * 다른 획을 지우지 않게 따로 그린 캔버스에서 바깥 굵은 선을 긋고 안쪽을 도려낸 뒤 얹는다.
 * 점처럼 작은 획은 지우개 동그라미보다 큰 점선 동그라미를 더한다.
 */
function paintEraseOutlines(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  scale: number,
  pixelScale: number,
  eraserRadius: number,
) {
  const gap = 3 / scale
  const ring = 2 / scale
  // 테두리를 그릴 임시 캔버스는 지워질 획들을 감싸는 크기만(지면 전체 크기면 올려 둘 때마다 수백 ms)
  const box = unionRect(strokes.map(strokeBounds))
  if (!box) return
  const pad = gap + ring + 2
  const region = toPixelRect(
    { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 },
    pixelScale,
    ctx.canvas.width,
    ctx.canvas.height,
  )
  if (!region) return
  const off = document.createElement('canvas')
  off.width = region.width
  off.height = region.height
  const o = off.getContext('2d')
  if (!o) return
  o.setTransform(pixelScale, 0, 0, pixelScale, -region.x, -region.y)
  o.lineCap = 'round'
  o.lineJoin = 'round'
  o.strokeStyle = ERASE_COLOR
  const trace = (s: Stroke) => {
    o.beginPath()
    for (let i = 0; i + 1 < s.points.length; i += 3) {
      if (i === 0) o.moveTo(s.points[i], s.points[i + 1])
      else o.lineTo(s.points[i], s.points[i + 1])
    }
    if (s.points.length <= 3) o.lineTo(s.points[0] + 0.01, s.points[1])
  }
  for (const s of strokes) {
    trace(s)
    o.lineWidth = s.width + (gap + ring) * 2
    o.stroke()
  }
  o.globalCompositeOperation = 'destination-out'
  for (const s of strokes) {
    trace(s)
    o.lineWidth = s.width + gap * 2
    o.stroke()
  }
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(off, region.x, region.y)
  ctx.restore()

  const small = strokes.map(strokeBounds).filter((b) => Math.max(b.width, b.height) * scale < ERASE_SMALL_PX)
  if (small.length === 0) return
  ctx.save()
  ctx.strokeStyle = ERASE_COLOR
  ctx.lineWidth = 1.5 / scale
  ctx.setLineDash([5 / scale, 4 / scale])
  for (const b of small) {
    const r = Math.max(Math.max(b.width, b.height) / 2, eraserRadius) + 7 / scale
    ctx.beginPath()
    ctx.arc(b.x + b.width / 2, b.y + b.height / 2, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

const ERASE_COLOR = '#C2410C'

/** 강조한 레이어 둘레의 점선 상자와 이름표(장 좌표로 그린다, 화면에서 일정한 크기). 획이 없으면 그리지 않는다. */
function paintLayerTag(ctx: CanvasRenderingContext2D, box: { x: number; y: number; width: number; height: number } | null, name: string, scale: number) {
  if (!box) return
  const px = (v: number) => v / scale
  const pad = px(10)
  const x = box.x - pad
  const y = box.y - pad
  const w = box.width + pad * 2
  const h = box.height + pad * 2
  ctx.save()
  ctx.strokeStyle = '#2A47B0'
  ctx.lineWidth = px(2)
  ctx.setLineDash([px(6), px(4)])
  ctx.strokeRect(x, y, w, h)
  ctx.setLineDash([])
  ctx.font = `600 ${px(13)}px 'Gothic A1', sans-serif`
  const tw = ctx.measureText(name).width + px(14)
  const th = px(22)
  // 이름표는 오른쪽 위(레이어 창은 왼쪽에 뜬다). 위쪽에 자리가 없으면 상자 안쪽 위에 붙인다
  const tx = x + w - tw
  const ty = y - th < 0 ? y : y - th
  ctx.fillStyle = '#2A47B0'
  ctx.fillRect(tx, ty, tw, th)
  ctx.fillStyle = '#FFFFFF'
  ctx.textBaseline = 'middle'
  ctx.fillText(name, tx + px(7), ty + th / 2)
  ctx.restore()
}
