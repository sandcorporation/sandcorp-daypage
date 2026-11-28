import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useReorder } from './useReorder'
import * as Y from 'yjs'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { useAnnouncer } from '../components/useAnnouncer'
import { eulReul } from '../josa'
import { readStrokes } from './doc'
import { PAGE_HEIGHT, PAGE_WIDTH } from './geometry'
import {
  addLayer,
  deleteLayer,
  layerPlan,
  MAX_LAYER_NAME,
  MAX_LAYERS,
  moveLayer,
  readLayers,
  renameLayer,
  setLayerLocked,
  setLayerOpacity,
  type Layer,
} from './layers'
import { paintLayers } from './render'
import { useLayers } from './useLayers'

const THUMB_W = 40
const THUMB_H = Math.round((THUMB_W * PAGE_HEIGHT) / PAGE_WIDTH)

function Thumbnail({ doc, layer, version }: { doc: Y.Doc; layer: Layer; version: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, THUMB_W * 2, THUMB_H * 2)
    const plan = layerPlan(readStrokes(doc), readLayers(doc)).filter((p) => p.layer.id === layer.id)
    paintLayers(ctx, plan.map((p) => ({ ...p, layer: { ...p.layer, opacity: 1 } })), (THUMB_W * 2) / PAGE_WIDTH)
  }, [doc, layer.id, version])
  return <canvas ref={ref} className="layer-thumb" width={THUMB_W * 2} height={THUMB_H * 2} aria-hidden="true" />
}

const EYE = 'M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6z'
const EYE_OFF = 'M2 10s3-6 8-6c2 0 3.6.8 4.9 1.8M18 10s-3 6-8 6c-2 0-3.6-.8-4.9-1.8M3 17L17 3'
const PENCIL = 'M4 16l1-4 8-8 3 3-8 8z'
const TRASH = 'M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11'
// 순서 바꾸기 손잡이(점 여섯 개)
const GRIP = 'M7.5 5h.01M12.5 5h.01M7.5 10h.01M12.5 10h.01M7.5 15h.01M12.5 15h.01'
const LOCK ='M5 9h10v8H5zM7 9V6a3 3 0 016 0v3'
const UNLOCK = 'M5 9h10v8H5zM7 9V6a3 3 0 015.6-1.5'

function Icon({ d, children }: { d: string; children?: ReactNode }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d={d} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      {children}
    </svg>
  )
}

type Props = {
  doc: Y.Doc
  origin?: unknown
  /** 지금 그리는 레이어 */
  current: string
  onCurrent: (id: string) => void
  /** 내 화면에서만 숨긴 레이어 */
  hidden: ReadonlySet<string>
  onToggleHidden: (id: string) => void
  /** 화면에서 강조할 레이어(줄에 올리거나 포커스). null이면 강조를 푼다 */
  onHighlight?: (id: string | null) => void
}

export function LayerPanel({ doc, origin, current, onCurrent, hidden, onToggleHidden, onHighlight }: Props) {
  // 패널이 닫히면 강조를 푼다
  const highlightRef = useRef(onHighlight)
  useEffect(() => {
    highlightRef.current = onHighlight
  })
  useEffect(() => () => highlightRef.current?.(null), [])
  const { layers, stats, version } = useLayers(doc)
  const full = layers.length >= MAX_LAYERS
  const [editing, setEditing] = useState<string | null>(null)
  const active = layers.find((l) => l.id === current)
  const [deleting, setDeleting] = useState<string | null>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  // 이름 칸을 키보드로 닫으면 그 줄의 이름 바꾸기 버튼으로 돌아간다
  const renameRefs = useRef(new Map<string, HTMLButtonElement>())
  const refocusRename = useRef<string | null>(null)
  useEffect(() => {
    if (editing !== null || refocusRename.current === null) return
    renameRefs.current.get(refocusRename.current)?.focus()
    refocusRename.current = null
  }, [editing])
  const doomed = layers.find((l) => l.id === deleting)
  const doomedStats = doomed ? (stats.get(doomed.id) ?? { count: 0, authors: [] }) : null

  const indexOf = (id: string) => layers.findIndex((l) => l.id === id)
  const { node: announced, announce } = useAnnouncer()
  function move(id: string, to: number) {
    const from = indexOf(id)
    // 이 장에 없는 줄(장이 바뀌기 전에 잡은 것)은 옮기지 않는다
    if (from < 0 || to < 0 || to >= layers.length || to === from) return
    moveLayer(doc, id, to, origin)
    announce(`${layers[from].name} 순서를 바꿨어요`)
  }
  // 끌어서 순서 바꾸기(손가락은 손잡이로). 놓은 자리의 순서로 옮긴다.
  const reorder = useReorder((from, to) => move(from, indexOf(to)))

  function onPickKey(e: KeyboardEvent, layer: Layer) {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    e.preventDefault()
    // 목록은 위가 앞(높은 순서)이다
    move(layer.id, indexOf(layer.id) + (e.key === 'ArrowUp' ? 1 : -1))
  }

  return (
    <div className="layer-panel">
      <ul className="layer-list">
        {[...layers].reverse().map((layer) => {
          const st = stats.get(layer.id) ?? { count: 0, authors: [] }
          const isActive = layer.id === current
          const isHidden = hidden.has(layer.id)
          const rowClass = ['layer-row', isActive && 'active', isHidden && 'hidden-layer', reorder.rowClass(layer.id)]
            .filter(Boolean)
            .join(' ')
          return (
            <li
              key={layer.id}
              className={rowClass}
              {...reorder.rowProps(layer.id)}
              onPointerEnter={() => onHighlight?.(layer.id)}
              onPointerLeave={() => onHighlight?.(null)}
              onFocus={() => onHighlight?.(layer.id)}
              onBlur={() => onHighlight?.(null)}
            >
              <button
                type="button"
                className="layer-grip"
                aria-label={`${layer.name} 순서 바꾸기`}
                title="끌어서 순서 바꾸기(Alt+↑/↓)"
                {...reorder.handleProps(layer.id)}
                onKeyDown={(e) => onPickKey(e, layer)}
              >
                <Icon d={GRIP} />
              </button>
              {editing === layer.id ? (
                <span className="layer-pick">
                  <Thumbnail doc={doc} layer={layer} version={version} />
                  <input
                    className="layer-rename"
                    aria-label="레이어 이름"
                    defaultValue={layer.name}
                    maxLength={MAX_LAYER_NAME}
                    autoFocus
                    onFocus={(e) => e.currentTarget.select()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        refocusRename.current = layer.id
                        renameLayer(doc, layer.id, e.currentTarget.value, origin)
                        setEditing(null)
                      } else if (e.key === 'Escape') {
                        // 창까지 닫히지 않게 여기서 멈춘다
                        e.stopPropagation()
                        e.nativeEvent.stopImmediatePropagation()
                        refocusRename.current = layer.id
                        setEditing(null)
                      }
                    }}
                    onBlur={(e) => {
                      renameLayer(doc, layer.id, e.currentTarget.value, origin)
                      setEditing(null)
                    }}
                  />
                </span>
              ) : (
                <button
                  type="button"
                  className="layer-pick"
                  aria-pressed={isActive}
                  aria-label={`${layer.name}${isActive ? ' (지금 그리는 레이어)' : ''}`}
                  title="손잡이를 끌거나 Alt+↑/↓로 순서 바꾸기"
                  onClick={() => onCurrent(layer.id)}
                  onKeyDown={(e) => onPickKey(e, layer)}
                >
                  <Thumbnail doc={doc} layer={layer} version={version} />
                  <span className="layer-text">
                    <span className="layer-name">{layer.name}</span>
                    <span className="layer-meta">
                      획 {st.count}개{st.authors.length > 0 && ` · ${st.authors.join(', ')}`}
                      {layer.locked && ' · 잠김'}
                      {isHidden ? ' · 내 화면에서 숨김' : isActive ? ' · 지금 그리는 곳' : ''}
                    </span>
                  </span>
                </button>
              )}
              <button
                ref={(el) => {
                  if (el) renameRefs.current.set(layer.id, el)
                  else renameRefs.current.delete(layer.id)
                }}
                type="button"
                className="layer-icon-btn"
                aria-label={`${layer.name} 이름 바꾸기`}
                title="이름 바꾸기"
                onClick={() => setEditing(layer.id)}
              >
                <Icon d={PENCIL} />
              </button>
              <button
                type="button"
                className="layer-icon-btn"
                aria-label={`${layer.name} 지우기`}
                title={layers.length <= 1 ? '마지막 남은 레이어는 지울 수 없어요' : '레이어 지우기'}
                disabled={layers.length <= 1}
                onClick={() => setDeleting(layer.id)}
              >
                <Icon d={TRASH} />
              </button>
              <button
                type="button"
                className="layer-icon-btn"
                aria-label={`${layer.name} 잠그기`}
                title="잠금: 잠근 레이어에는 아무도 그리거나 지우지 못해요"
                aria-pressed={layer.locked}
                onClick={() => setLayerLocked(doc, layer.id, !layer.locked, origin)}
              >
                <Icon d={layer.locked ? LOCK : UNLOCK} />
              </button>
              <button
                type="button"
                className="layer-icon-btn"
                aria-label={`${layer.name} 보이기`}
                title="내 화면에서만 보이기·숨기기"
                aria-pressed={!isHidden}
                onClick={() => onToggleHidden(layer.id)}
              >
                <Icon d={isHidden ? EYE_OFF : EYE}>
                  {!isHidden && <circle cx="10" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.7" />}
                </Icon>
              </button>
            </li>
          )
        })}
      </ul>
      {active && (
        <label className="layer-opacity">
          불투명도
          <input
            type="range"
            min={10}
            max={100}
            step={5}
            value={Math.round(active.opacity * 100)}
            onChange={(e) => setLayerOpacity(doc, active.id, Number(e.target.value) / 100, origin)}
          />
          <span aria-hidden="true">{Math.round(active.opacity * 100)}%</span>
        </label>
      )}
      {announced}
      <div className="layer-foot">
        <button
          ref={addRef}
          type="button"
          className="btn"
          aria-disabled={full || undefined}
          onClick={() => {
            if (full) return
            const id = addLayer(doc, origin)
            if (!id) return
            onCurrent(id)
            announce('새 레이어를 만들었어요')
          }}
        >
          + 새 레이어
        </button>
        <p className="tool-pop-caption">
          {full && `레이어는 ${MAX_LAYERS}개까지예요. `}위에 있는 레이어가 앞에 보여요. 글 상자는 항상 맨 위예요.
        </p>
        {doomed && doomedStats && (
          <ConfirmDialog
            title={`‘${doomed.name}’${eulReul(doomed.name)} 지울까요?`}
            confirmLabel="지우기"
            fallbackFocus={() => addRef.current}
            onCancel={() => setDeleting(null)}
            onConfirm={() => {
              deleteLayer(doc, doomed.id, origin)
              announce(`‘${doomed.name}’ 레이어를 지웠어요`)
              setDeleting(null)
            }}
          >
            <p>
              이 레이어의 획 {doomedStats.count}개가 함께 사라져요
              {doomedStats.authors.length > 0 && ` (그린 사람: ${doomedStats.authors.join(', ')})`}.
            </p>
            <p>지운 뒤 되돌리기를 누르면 다시 살아나요.</p>
          </ConfirmDialog>
        )}
        <p className="tool-pop-caption">
          선택·이동 도구로 레이어의 그림을 끌면 스티커처럼 레이어째 옮겨져요(처음부터 있던 레이어는 페이지라 한 획씩).
        </p>
        <p className="tool-pop-caption">눈은 내 화면에서만 숨기고, 자물쇠는 모두가 못 그리고 못 지우게 해요. 이름·순서·불투명도도 모두에게 적용돼요.</p>
      </div>
    </div>
  )
}
