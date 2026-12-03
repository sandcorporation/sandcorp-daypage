import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { useReorder } from './useReorder'
import * as Y from 'yjs'
import { useAnnouncer } from '../components/useAnnouncer'
import { usePhotos } from './PhotoLayer'
import { deletePhoto, movePhoto, PHOTO_LIMIT, photoNames, photoUrl, type Photo } from './photos'
import type { UndoStep } from './undo'

const EYE = 'M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6z'
const EYE_OFF = 'M2 10s3-6 8-6c2 0 3.6.8 4.9 1.8M18 10s-3 6-8 6c-2 0-3.6-.8-4.9-1.8M3 17L17 3'
const TRASH = 'M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11'
// 순서 바꾸기 손잡이(점 여섯 개)
const GRIP = 'M7.5 5h.01M12.5 5h.01M7.5 10h.01M12.5 10h.01M7.5 15h.01M12.5 15h.01'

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
  /** 사진 주소 앞부분(photoBase) */
  base: string
  /** 내 화면에서만 숨긴 사진 */
  hidden: ReadonlySet<string>
  onToggleHidden: (id: string) => void
  /** 지면에서 강조할 사진(줄에 올리거나 포커스). null이면 강조를 푼다 */
  onHighlight?: (id: string | null) => void
  /** 사진 붙이기(파일 고르기) */
  onAdd: () => void
  /** 붙일 수 없을 때의 까닭(한도·올리는 중) */
  addBlocked: string | null
  /** 목록에서 사진을 뺀 뒤(알림 자리). step: 그 빼기만 담은 되돌리기 단계 */
  onRemoved: (step: UndoStep, byKey: boolean) => void
  /** 되돌리기 한 단계로 묶는다(useUndo) */
  inStep: (prev: UndoStep, change: () => void) => UndoStep
  /** 줄을 눌러 사진을 골랐다: 바로 옮기고 키울 수 있게 손잡이를 띄울 자리 */
  onPick?: () => void
}

/**
 * 사진 패널: 이 페이지에 붙은 사진을 레이어 패널처럼 한눈에 보고 붙이기·빼기·겹치는 순서·숨기기를 한다.
 * 줄을 누르면 그 사진이 있는 자리로 지면을 옮기고 고른다(내 화면에서 숨긴 사진은 빼고).
 */
export function PhotoPanel({ doc, origin, base, hidden, onToggleHidden, onHighlight, onAdd, addBlocked, onRemoved, inStep, onPick }: Props) {
  // 패널이 닫히면 강조를 푼다
  const highlightRef = useRef(onHighlight)
  useEffect(() => {
    highlightRef.current = onHighlight
  })
  useEffect(() => () => highlightRef.current?.(null), [])
  const photos = usePhotos(doc)
  const label = photoNames(photos)
  const indexOf = (id: string) => photos.findIndex((p) => p.id === id)
  const { node: announced, announce } = useAnnouncer()
  function move(id: string, to: number) {
    const from = indexOf(id)
    // 이 장에 없는 줄(장이 바뀌기 전에 잡은 것)은 옮기지 않는다
    if (from < 0 || to < 0 || to >= photos.length || to === from) return
    movePhoto(doc, id, to, origin)
    announce(`${label.get(id) ?? '사진'} 순서를 바꿨어요`)
  }
  // 끌어서 순서 바꾸기(손가락은 손잡이로). 놓은 자리의 순서로 옮긴다.
  const reorder = useReorder((from, to) => move(from, indexOf(to)))

  function onPickKey(e: KeyboardEvent, p: Photo) {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    e.preventDefault()
    // 목록은 위가 앞(높은 순서)이다
    move(p.id, indexOf(p.id) + (e.key === 'ArrowUp' ? 1 : -1))
  }

  function reveal(id: string) {
    document.querySelector(`img.photo[data-photo-id="${id}"]`)?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
    // 손잡이는 선택·이동 도구에서 뜬다(#452)
    if (!hidden.has(id)) onPick?.()
  }

  return (
    <div className="layer-panel photo-panel">
      {photos.length === 0 ? (
        <p className="tool-pop-caption photo-empty">이 페이지에는 아직 사진이 없어요.</p>
      ) : (
        <ul className="layer-list">
          {[...photos].reverse().map((p) => {
            const name = label.get(p.id) ?? '사진'
            const isHidden = hidden.has(p.id)
            const rowClass = ['layer-row', isHidden && 'hidden-layer', reorder.rowClass(p.id)].filter(Boolean).join(' ')
            return (
              <li
                key={p.id}
                className={rowClass}
                {...reorder.rowProps(p.id)}
                onPointerEnter={() => onHighlight?.(p.id)}
                onPointerLeave={() => onHighlight?.(null)}
                onFocus={() => onHighlight?.(p.id)}
                onBlur={() => onHighlight?.(null)}
              >
                <button
                  type="button"
                  className="layer-grip"
                  aria-label={`${name} 순서 바꾸기`}
                  title="끌어서 순서 바꾸기(Alt+↑/↓)"
                  {...reorder.handleProps(p.id)}
                  onKeyDown={(e) => onPickKey(e, p)}
                >
                  <Icon d={GRIP} />
                </button>
                <button
                  type="button"
                  className="layer-pick"
                  aria-label={`${name}, 붙인 사람 ${p.author}`}
                  title="눌러서 사진 고르기 · 손잡이를 끌거나 Alt+↑/↓로 순서 바꾸기"
                  onClick={() => reveal(p.id)}
                  onKeyDown={(e) => onPickKey(e, p)}
                >
                  <img className="photo-thumb" src={photoUrl(base, p.src)} alt="" draggable={false} />
                  <span className="layer-text">
                    <span className="layer-name">{name}</span>
                    <span className="layer-meta">
                      {p.author}
                      {isHidden && ' · 내 화면에서 숨김'}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="layer-icon-btn"
                  aria-label={`${name} 모두에게서 빼기`}
                  title="모두에게서 빼기"
                  onClick={(e) => {
                    onHighlight?.(null)
                    // 지면에서 뺄 때와 같은 알림(되돌리기)을 띄운다(#443-12)
                    onRemoved(inStep(null, () => deletePhoto(doc, p.id, origin)), e.detail === 0)
                  }}
                >
                  <Icon d={TRASH} />
                </button>
                <button
                  type="button"
                  className="layer-icon-btn hide-toggle"
                  aria-label={`${name} 내 화면에서만 숨기기`}
                  title="내 화면에서만 숨기기"
                  aria-pressed={isHidden}
                  onClick={() => onToggleHidden(p.id)}
                >
                  <Icon d={isHidden ? EYE_OFF : EYE}>
                    {!isHidden && <circle cx="10" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.7" />}
                  </Icon>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {announced}
      <div className="layer-foot">
        <button type="button" className="btn" data-autofocus aria-disabled={!!addBlocked || undefined} title={addBlocked ?? '용량을 줄여서 붙여요'} onClick={() => addBlocked || onAdd()}>
          + 사진 붙이기
        </button>
        <p className="tool-pop-caption">
          {photos.length}/{PHOTO_LIMIT}장
        </p>
      </div>
    </div>
  )
}
