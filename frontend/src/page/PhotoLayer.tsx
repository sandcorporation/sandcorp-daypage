import { focusSpot } from '../components/focusSpot'
import { useAnnouncer } from '../components/useAnnouncer'
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import * as Y from 'yjs'
import { LINE_GAP, PAGE_HEIGHT, PAGE_WIDTH } from './geometry'
import { frameBorder, handleSpots, type Spot } from './handleSpots'
import { useFingerScrolls, usePageViewTransform } from './viewContext'
import { pressAction } from './penOnly'
import { pageDeltaOf } from './viewTransform'
import { deletePhoto, photoNames, photosMap, PHOTO_MIN_SIDE, photoUrl, readPhotos, updatePhoto, type Photo } from './photos'
import { PAN_START_EVENT } from './touchPan'
import { NUDGE_X } from './textbox'
import type { UndoStep } from './undo'
import { usePendingEdit } from './pendingEdits'

/** 장의 사진 목록(보이는 것만). 사진 맵이 바뀔 때마다 다시 읽는다. */
export function usePhotos(doc: Y.Doc): Photo[] {
  const [photos, setPhotos] = useState<Photo[]>(() => readPhotos(doc))
  useEffect(() => {
    const map = photosMap(doc)
    const read = () => setPhotos(readPhotos(doc))
    read()
    map.observeDeep(read)
    return () => map.unobserveDeep(read)
  }, [doc])
  return photos
}

type ImagesProps = {
  doc: Y.Doc
  /** 사진 주소 앞부분(photoBase) */
  base: string
  preview?: PhotoDrag | null
  /** 내 화면에서만 숨긴 사진 */
  hidden?: ReadonlySet<string>
  /** 사진 패널에서 올려 둔 사진: 테두리로 표시 */
  highlight?: string | null
  /** 지금 보기 배율(알림 글자를 화면에서 같은 크기로 두려고) */
  scale?: number
}

/** 종이 위·채색 아래에 깔리는 사진들(PageView의 underlay). 포인터는 받지 않는다. */
export function PhotoImages({ doc, base, preview, hidden, highlight, scale = 1 }: ImagesProps) {
  const photos = usePhotos(doc)
  // 못 받은 사진 id. 자리에 「사진을 잠시 못 불러와요」를 보인다(#420-13)
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set())
  const mark = (id: string, on: boolean) =>
    setBroken((prev) => {
      if (prev.has(id) === on) return prev
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  return (
    <>
      {photos.filter((p) => !hidden?.has(p.id)).map((p) => {
        const r = preview?.id === p.id ? preview : p
        return (
          <Fragment key={p.id}>
            {broken.has(p.id) && (
              <div
                className="photo-missing"
                role="img"
                aria-label="사진을 잠시 못 불러와요"
                style={{ left: r.x, top: r.y, width: r.width, height: r.height }}
              >
                <span style={{ fontSize: 13 / scale }}>사진을 잠시 못 불러와요</span>
              </div>
            )}
            <img
              data-photo-id={p.id}
              className={`photo${highlight === p.id ? ' is-highlighted' : ''}`}
              src={photoUrl(base, p.src)}
              alt=""
              draggable={false}
              // 사진 저장소가 꺼져 있거나 원본이 없어 못 받으면 깨진 그림 대신 숨긴다(자리·손잡이는 그대로)
              onError={(e) => {
                e.currentTarget.setAttribute('data-broken', '')
                mark(p.id, true)
              }}
              onLoad={(e) => {
                e.currentTarget.removeAttribute('data-broken')
                mark(p.id, false)
              }}
              style={{ left: r.x, top: r.y, width: r.width, height: r.height }}
            />
          </Fragment>
        )
      })}
    </>
  )
}

export type PhotoDrag = { id: string; x: number; y: number; width: number; height: number }

type ControlsProps = {
  doc: Y.Doc
  scale: number
  origin: unknown
  /** 끄는 동안의 자리(놓을 때 한 번만 문서에 쓴다) */
  onPreview: (drag: PhotoDrag | null) => void
  /** 내 화면에서만 숨긴 사진(손잡이도 숨긴다) */
  hidden?: ReadonlySet<string>
  /** 지면에서 사진을 뺀 뒤(알림 자리). step: 그 빼기만 담은 되돌리기 단계 */
  onRemoved?: (step: UndoStep, byKey: boolean) => void
  /** 이어 누른 화살표를 되돌리기 한 단계로 묶는다(useUndo) */
  inStep: (prev: UndoStep, change: () => void) => UndoStep
}

/** 끄는 결과: 옮기면 장 안에, 키우면 가로세로 비율을 지키며 장 안에 */
export function dragResult(kind: 'move' | 'resize', p: Photo, dx: number, dy: number): PhotoDrag {
  if (kind === 'move') {
    return {
      id: p.id,
      x: Math.round(Math.min(Math.max(0, p.x + dx), PAGE_WIDTH - p.width)),
      y: Math.round(Math.min(Math.max(0, p.y + dy), PAGE_HEIGHT - p.height)),
      width: p.width,
      height: p.height,
    }
  }
  const ratio = p.height / p.width
  const maxW = Math.min(PAGE_WIDTH - p.x, (PAGE_HEIGHT - p.y) / ratio)
  const minW = PHOTO_MIN_SIDE / Math.min(1, ratio)
  // 손잡이를 더 많이 끈 쪽(가로 또는 세로를 폭으로 바꾼 값)을 따른다
  const grow = Math.abs(dx) >= Math.abs(dy / ratio) ? dx : dy / ratio
  const width = Math.round(Math.min(maxW, Math.max(minW, p.width + grow)))
  return { id: p.id, x: p.x, y: p.y, width, height: Math.round(width * ratio) }
}

/** Shift를 누른 화살표의 걸음 배수 */
const BIG_STEP = 4

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/**
 * 손잡이의 화살표 키 결과(화살표가 아니면 null). 옮기기는 글 상자 손잡이와 같은 걸음(가로 NUDGE_X, 세로 한 줄),
 * 크기는 오른쪽·아래가 키우고 왼쪽·위가 줄인다(폭으로 NUDGE_X). 장 안에 두는 규칙은 끌 때와 같다.
 */
function nudgeResult(kind: 'move' | 'resize', p: Photo, key: string, big: boolean): PhotoDrag | null {
  const arrow = ARROWS[key]
  if (!arrow) return null
  const [ax, ay] = arrow
  const k = big ? BIG_STEP : 1
  if (kind === 'resize') return dragResult(kind, p, (ax + ay) * NUDGE_X * k, 0)
  return dragResult(kind, p, ax * NUDGE_X * k, ay * LINE_GAP * k)
}

/**
 * 선택·이동 도구일 때 사진마다 옮기기 손잡이·크기 손잡이·빼기 단추를 보인다(장 맨 위 레이어).
 * 사진 몸통은 누르지 않아 사진 위에 쓴 획을 그대로 고를 수 있다.
 */
export function PhotoControls({ doc, scale, origin, onPreview, hidden, onRemoved, inStep }: ControlsProps) {
  const photos = usePhotos(doc)
  // 번호는 숨긴 사진까지 세어 사진 패널의 이름과 같게 한다
  const names = photoNames(photos)
  return (
    <>
      {photos.filter((p) => !hidden?.has(p.id)).map((p) => (
        <PhotoControl
          key={p.id}
          name={names.get(p.id) ?? '사진'}
          photo={p}
          doc={doc}
          scale={scale}
          origin={origin}
          onPreview={onPreview}
          onRemoved={onRemoved}
          inStep={inStep}
        />
      ))}
    </>
  )
}

function PhotoControl({ name, photo, doc, scale, origin, onPreview, onRemoved, inStep }: ControlsProps & { name: string; photo: Photo }) {
  /** 지금 초점이 있는 손잡이에서 화살표로 만든 되돌리기 단계 */
  const step = useRef<UndoStep>(null)
  const { node: announced, announce } = useAnnouncer()
  /** 화살표를 놓을 때 한 번 읽어 줄 결과(누르고 있는 동안은 읽지 않는다, #434-22) */
  const nudged = useRef<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<PhotoDrag | null>(null)
  const start = useRef<{
    kind: 'move' | 'resize'
    client: { x: number; y: number }
    rect: { left: number; top: number }
    last: { x: number; y: number }
    target: HTMLElement
    pointerId: number
  } | null>(null)
  const r = drag ?? photo
  const ui = useMemo(() => ({ transform: `scale(${1 / scale})` }), [scale])
  const spots = handleSpots(r, scale)
  const border = frameBorder(scale)
  const placed = (spot: Spot | undefined) =>
    spot
      ? { ...ui, left: spot.left / scale - border, top: spot.top / scale - border, right: 'auto', bottom: 'auto', transformOrigin: '0 0' }
      : ui

  const view = usePageViewTransform()
  const fingerScrolls = useFingerScrolls()

  function frameRect() {
    const box = rootRef.current?.closest('.page-frame')?.getBoundingClientRect()
    return { left: box?.left ?? 0, top: box?.top ?? 0 }
  }

  function apply(): PhotoDrag | null {
    const s = start.current
    if (!s) return null
    const { dx, dy } = pageDeltaOf(view, s.client, s.rect, s.last, frameRect(), scale)
    const next = dragResult(s.kind, photo, dx, dy)
    setDrag(next)
    onPreview(next)
    return next
  }

  // 끄는 중 스크롤해도 따라가고, 손가락 스크롤·핀치가 시작되면 거둔다(TextLayer와 같다).
  useEffect(() => {
    if (!drag) return
    const onScroll = () => void apply()
    const frame = rootRef.current?.closest('.page-frame')
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    frame?.addEventListener(PAN_START_EVENT, cancel)
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true })
      frame?.removeEventListener(PAN_START_EVENT, cancel)
    }
  })

  usePendingEdit(() => {
    const held = start.current !== null
    start.current = null
    return held ? { kind: 'photo', from: photo, to: drag } : null
  })

  function begin(kind: 'move' | 'resize', e: ReactPointerEvent<HTMLElement>) {
    // 손가락이 화면만 옮기는 동안은 손잡이를 끌지 않고 지면(PageView)에 맡긴다(#357, TextLayer와 같다)
    if (pressAction(e.pointerType, fingerScrolls, 'handle') === 'pan') return
    e.preventDefault()
    if (e.pointerType !== 'touch') e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    const client = { x: e.clientX, y: e.clientY }
    start.current = { kind, client, rect: frameRect(), last: client, target: e.currentTarget, pointerId: e.pointerId }
    apply()
  }

  function move(e: ReactPointerEvent<HTMLElement>) {
    if (!start.current) return
    start.current.last = { x: e.clientX, y: e.clientY }
    apply()
  }

  function end(e: ReactPointerEvent<HTMLElement>) {
    if (!start.current) return
    start.current.last = { x: e.clientX, y: e.clientY }
    const next = apply()
    start.current = null
    setDrag(null)
    onPreview(null)
    if (!next) return
    const { x, y, width, height } = next
    if (x !== photo.x || y !== photo.y || width !== photo.width || height !== photo.height) {
      updatePhoto(doc, photo.id, { x, y, width, height }, origin)
    }
  }

  function cancel() {
    const s = start.current
    start.current = null
    setDrag(null)
    onPreview(null)
    try {
      s?.target.releasePointerCapture(s.pointerId)
    } catch {
      // 이미 놓였으면 그만
    }
  }

  function nudge(kind: 'move' | 'resize', e: ReactKeyboardEvent<HTMLElement>) {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const next = nudgeResult(kind, photo, e.key, e.shiftKey)
    if (!next) return
    // 장 스크롤이나 화살표에 둔 화면 단축키로 새지 않게
    e.preventDefault()
    e.stopPropagation()
    const { x, y, width, height } = next
    nudged.current = kind === 'move' ? `${name} 위치 ${x},${y}` : `${name} 크기 ${Math.round((width / PAGE_WIDTH) * 100)}%`
    if (x === photo.x && y === photo.y && width === photo.width && height === photo.height) return
    step.current = inStep(step.current, () => updatePhoto(doc, photo.id, { x, y, width, height }, origin))
  }

  function endStep() {
    step.current = null
    nudged.current = null
  }

  function sayNudged(e: ReactKeyboardEvent<HTMLElement>) {
    if (!ARROWS[e.key] || nudged.current === null) return
    announce(nudged.current)
    nudged.current = null
  }

  return (
    <div
      ref={rootRef}
      className={`photo-frame${drag ? ' is-dragging' : ''}${spots ? ' has-outside-handles' : ''}`}
      data-photo-id={photo.id}
      style={{ left: r.x, top: r.y, width: r.width, height: r.height, borderWidth: border }}
    >
      <button
        type="button"
        data-page-ui=""
        className="photo-grip"
        style={placed(spots?.grip)}
        aria-label={`${name} 옮기기`}
        title="끌어서 옮기기 · 화살표 키로 한 걸음(Shift는 크게)"
        onKeyDown={(e) => nudge('move', e)}
        onKeyUp={sayNudged}
        onBlur={endStep}
        onPointerDown={(e) => begin('move', e)}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={cancel}
      >
        <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
          {[3, 8, 13].flatMap((cy) => [2, 8].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.6" fill="currentColor" />))}
        </svg>
      </button>
      <button
        type="button"
        data-page-ui=""
        className="photo-remove"
        style={placed(spots?.remove)}
        aria-label={`${name} 빼기`}
        title={`${name} 빼기`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          // 단추는 사진과 함께 사라진다
          focusSpot(e.currentTarget.closest<HTMLElement>('.page-viewport'))
          // 알림의 「되돌리기」가 이 빼기만 되살리게 따로 한 단계로 둔다(#434-14)
          const step = inStep(null, () => deletePhoto(doc, photo.id, origin))
          // 키로 누른 클릭은 detail이 0이다
          onRemoved?.(step, e.detail === 0)
        }}
      >
        ×
      </button>
      <button
        type="button"
        data-page-ui=""
        className="photo-handle"
        style={placed(spots?.handle)}
        aria-label={`${name} 크기 조절`}
        title="끌어서 크기 조절 · 화살표 키로 한 걸음(Shift는 크게)"
        onKeyDown={(e) => nudge('resize', e)}
        onKeyUp={sayNudged}
        onBlur={endStep}
        onPointerDown={(e) => begin('resize', e)}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={cancel}
      />
      {announced}
    </div>
  )
}
