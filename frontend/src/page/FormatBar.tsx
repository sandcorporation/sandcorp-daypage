import type { ChainedCommands } from '@tiptap/core'
import { useEditorState, type Editor } from '@tiptap/react'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { TEXT_COLORS, TEXT_SIZES } from './editorExtensions'
import { placeFormatBar, shiftIntoBounds, type Covers, type Rect } from './formatBarPlacement'
import { formatScope, formatSummary, MIXED, stepFontSizes } from './formatScope'
import { resolveFontSize } from './textStyle'
import { usePageViewTransform } from './viewContext'
import { displayDeltaToPage, invertMatrix, isIdentityView, viewMatrix, type ViewTransform } from './viewTransform'

// 누르는 동안 편집기의 선택·포커스를 지킨다.
const keep = (e: PointerEvent) => e.preventDefault()

const EDGE = 8

/**
 * 요소가 보일 수 있는 범위: 화면과, 넘침을 잘라 내는 조상들이 겹친 영역.
 * 지면 보이는 칸에서는 요소의 scroll-margin(떠 있는 도구 막대 몫)만큼 더 비켜선다.
 */
function visibleBounds(el: HTMLElement): Rect {
  let left = EDGE
  let right = window.innerWidth - EDGE
  let top = EDGE
  let bottom = window.innerHeight - EDGE
  const style = getComputedStyle(el)
  for (let p = el.parentElement; p; p = p.parentElement) {
    const ps = getComputedStyle(p)
    const r = p.getBoundingClientRect()
    const viewport = p.classList.contains('page-viewport')
    if (ps.overflowX !== 'visible') {
      // 세로 스크롤 막대 자리는 뺀다
      const innerRight = p.clientWidth ? r.left + p.clientLeft + p.clientWidth : r.right
      left = Math.max(left, r.left + ((viewport && parseFloat(style.scrollMarginLeft)) || EDGE))
      right = Math.min(right, innerRight - ((viewport && parseFloat(style.scrollMarginRight)) || EDGE))
    }
    if (ps.overflowY !== 'visible') {
      top = Math.max(top, r.top + EDGE)
      bottom = Math.min(bottom, r.bottom - EDGE)
    }
  }
  return { left, right, top, bottom }
}

/** 화면 위·아래 가장자리에 떠 있는 것(보이는 칸의 세로 끝을 깎는다) */
function floatingCovers(): Covers {
  const rects = (sel: string) => [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect())
  return {
    top: rects('.note-header, .toolbar[data-dock="top"]'),
    bottom: rects('.bottom-area > *, .toolbar[data-dock="bottom"], .curve-bar'),
  }
}

/** 보기 회전·거울을 거꾸로 돌리는 CSS 행렬(막대가 화면에 바로 서게) */
function uprightCss(view: ViewTransform): string {
  if (isIdentityView(view)) return ''
  const [a, b, c, d] = invertMatrix(viewMatrix(view, 1, 1))
  return `matrix(${a},${b},${c},${d},0,0) `
}

const MARKS = [
  { mark: 'bold', label: '굵게', short: 'Ctrl+B', glyph: 'B', style: { fontWeight: 800 } },
  { mark: 'italic', label: '기울임', short: 'Ctrl+I', glyph: 'I', style: { fontStyle: 'italic', fontFamily: 'serif' } },
  { mark: 'underline', label: '밑줄', short: 'Ctrl+U', glyph: 'U', style: { textDecoration: 'underline' } },
  { mark: 'strike', label: '취소선', short: 'Ctrl+Shift+X', glyph: 'S', style: { textDecoration: 'line-through' } },
] as const

type Props = {
  editor: Editor
  scale: number
  /** 노트 색(#rrggbb). 기본 글자 색 뒤에 붙는다 */
  noteColors?: string[]
  /** 상자 기본 글자 크기(px). 작게·크게 비율과 px 조절의 기준 */
  baseSize?: number
  /** 키보드로 열었으면 첫 단추로 초점을 옮긴다 */
  autoFocus?: boolean
  /** Esc: 막대를 닫는다(글 상자로 초점을 돌리는 것은 부르는 쪽) */
  onClose?: () => void
  /** 초점이 막대 밖으로 나갔다. 새 초점 자리(없으면 null) */
  onFocusOut?: (to: EventTarget | null) => void
}

/** 글자 크기를 px로 정할 때의 범위와 한 번에 바꾸는 양 */
const TEXT_PX_MIN = 10
const TEXT_PX_MAX = 72
const TEXT_PX_STEP = 2

/** 편집 중인 글 상자 위에 뜨는 서식 막대. 장 레이어의 축소를 거꾸로 키워 화면에서 일정한 크기로 보인다. */
export function FormatBar({
  editor,
  scale,
  noteColors = [],
  baseSize = 28,
  autoFocus = false,
  onClose,
  onFocusOut,
}: Props) {
  const [colorsOpen, setColorsOpen] = useState(false)
  const barRef = useRef<HTMLDivElement>(null)
  const view = usePageViewTransform()
  // 자리는 막대의 실제 크기와 화면 좌표로 정한다(#294·#299): 막대는 보기를 돌려도 화면에 바로 서고,
  // 상자 왼쪽 위(칸이 없으면 아래)에 두되 화면·머리글·바닥 칩·보기 칸·붙은 도구 막대에 가리지 않게 민다.
  const place = useRef(() => {})
  place.current = () => {
    const el = barRef.current
    const box = el?.parentElement
    if (!el || !box) return
    el.style.translate = ''
    const size = { width: el.offsetWidth, height: el.offsetHeight }
    const grip = box.querySelector(':scope > .textbox-grip')?.getBoundingClientRect()
    const p = placeFormatBar(box.getBoundingClientRect(), size, visibleBounds(el), floatingCovers(), grip?.width ? grip : undefined)
    el.classList.toggle('below', p.below)
    const rect = el.getBoundingClientRect()
    const dx = p.left - rect.left
    const dy = p.top - rect.top
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return
    // translate는 상자(장) 좌표라, 화면에서의 이동을 보기 회전·거울을 거꾸로 거쳐 옮긴다
    const d = displayDeltaToPage(view, dx, dy, scale)
    el.style.translate = `${d.dx}px ${d.dy}px`
  }
  // 다시 그릴 때(배율·상자 자리)마다, 그리고 지면 스크롤·창 크기가 바뀔 때 다시 놓는다. 아래의 스크롤해 보이기보다 먼저다.
  useLayoutEffect(() => place.current())
  useEffect(() => {
    const onMove = () => place.current()
    window.addEventListener('scroll', onMove, { capture: true, passive: true })
    window.addEventListener('resize', onMove)
    return () => {
      window.removeEventListener('scroll', onMove, { capture: true })
      window.removeEventListener('resize', onMove)
    }
  }, [])
  // 열 때 아래 칩·보기 칸·아래 막대 등 바닥에 떠 있는 것에 가리지 않게 스크롤해 보인다(비켜설 몫은 CSS scroll-margin).
  // 키보드로 열었으면 첫 단추로 초점을 옮긴다.
  useLayoutEffect(() => {
    const el = barRef.current
    if (!el) return
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    if (autoFocus) el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
    // 여는 순간만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // 열려 있는 동안 Esc는 막대를 닫는다(초점이 편집기에 있어도). 캡처에서 전파를 끊어 집중 모드 나가기 등까지 가지 않게 한다.
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || !close.current) return
      e.preventDefault()
      e.stopPropagation()
      close.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  const colorsRef = useRef<HTMLSpanElement>(null)
  // 펼친 색 줄이 보이는 범위 밖으로 나가면 안쪽으로 민다(넓으면 왼쪽 끝을 맞춘다).
  useLayoutEffect(() => {
    const el = colorsRef.current
    if (!colorsOpen || !el) return
    el.style.translate = ''
    const r = el.getBoundingClientRect()
    const b = visibleBounds(el)
    const dx = shiftIntoBounds(r, b)
    if (dx) el.style.translate = `${dx}px 0`
  }, [colorsOpen, noteColors.length])
  // 눌림 표시는 서식이 걸릴 범위(커서가 접혀 있으면 상자 글 전체)의 실제 서식이다(#301).
  // 범위의 크기·색이 섞여 있으면 값을 비워 보인다(#306)
  const state = useEditorState({ editor, selector: ({ editor: e }) => formatSummary(e.state) })

  // 서식 명령을 서식이 걸릴 범위에 건다: 커서가 접혀 있으면 상자 글 전체를 잠깐 골라 걸고 커서를 제자리로 돌린다(#301).
  const apply = (cmd: (c: ChainedCommands) => ChainedCommands) => {
    const sel = editor.state.selection
    const scope = formatScope(editor.state)
    const chain = editor.chain().focus()
    if (scope && sel.empty) cmd(chain.setTextSelection(scope)).setTextSelection(sel.from).run()
    else cmd(chain).run()
  }
  const run = (fn: () => void) => () => fn()
  // 범위 글자 크기(px). 마크가 없으면 상자 기본 크기. 섞였으면 하나로 보이지 않는다
  const pxs = state.fontSizes.map((f) => resolveFontSize(baseSize, f))
  const px = state.fontSize === MIXED ? null : pxs[0]
  // −/+는 조각마다 저마다 2px씩 바꾼다: 섞인 크기를 한 값으로 덮지 않는다(#306). 빈 상자면 다음에 칠 글의 크기.
  const stepPx = (delta: number) => () => {
    const scope = formatScope(editor.state)
    const limits = { min: TEXT_PX_MIN, max: TEXT_PX_MAX }
    if (scope) editor.chain().focus().command(({ tr }) => stepFontSizes(tr, scope, baseSize, delta, limits)).run()
    else apply((c) => c.setFontSize(`${Math.min(TEXT_PX_MAX, Math.max(TEXT_PX_MIN, pxs[0] + delta))}px`))
  }
  // 색을 고르면 펼친 색 줄을 닫는다. null이면 상자 기본색으로 되돌린다.
  const pickColor = (color: string | null) => () => {
    apply((c) => (color === null ? c.unsetColor() : c.setColor(color)))
    setColorsOpen(false)
  }
  const colorName = (color: string | null) =>
    color === null
      ? '상자 기본색'
      : (TEXT_COLORS.find((c) => c.color.toLowerCase() === color.toLowerCase())?.name ?? '노트 색 ' + color.toLowerCase())

  return (
    <div
      ref={barRef}
      className="format-bar"
      role="toolbar"
      aria-label="글자 서식"
      style={{ transform: `${uprightCss(view)}scale(${1 / scale})` }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onFocusOut?.(e.relatedTarget)
      }}
      onPointerDown={(e) => {
        keep(e)
        e.stopPropagation()
      }}
    >
      {MARKS.map((m) => (
        <button
          key={m.mark}
          type="button"
          className="format-btn"
          aria-label={m.label}
          title={`${m.label} (${m.short})`}
          aria-pressed={state[m.mark]}
          onPointerDown={keep}
          onClick={run(() => apply((c) => c.toggleMark(m.mark)))}
        >
          <span style={m.style}>{m.glyph}</span>
        </button>
      ))}
      <span className="format-sep" />
      <span className="format-color">
        <button
          type="button"
          className="format-btn"
          aria-label={`글자 색: ${state.color === MIXED ? '섞임' : colorName(state.color)}`}
          title="글자 색"
          aria-expanded={colorsOpen}
          data-stays-on-escape=""
          onPointerDown={keep}
          onClick={() => setColorsOpen((v) => !v)}
        >
          <span
            className={`format-swatch${state.color === MIXED ? ' mixed' : state.color ? '' : ' default'}`}
            style={state.color && state.color !== MIXED ? { background: state.color } : undefined}
          />
        </button>
        {colorsOpen && (
          <span ref={colorsRef} className="format-colors" role="group" aria-label="글자 색">
            <button
              type="button"
              className="format-btn"
              aria-label="글자 색 상자 기본색"
              title="상자 기본색"
              aria-pressed={state.color === null}
              onPointerDown={keep}
              onClick={pickColor(null)}
            >
              <span className="format-swatch default" />
            </button>
            {[...TEXT_COLORS.map((c) => ({ label: c.name, color: c.color as string })), ...noteColors.map((c) => ({ label: `노트 색 ${c}`, color: c }))].map(
              (c) => (
                <button
                  key={c.color}
                  type="button"
                  className="format-btn"
                  aria-label={`글자 색 ${c.label}`}
                  title={`글자 색 ${c.label}`}
                  aria-pressed={state.color !== MIXED && state.color?.toLowerCase() === c.color.toLowerCase()}
                  onPointerDown={keep}
                  onClick={pickColor(c.color)}
                >
                  <span className="format-swatch" style={{ background: c.color }} />
                </button>
              ),
            )}
          </span>
        )}
      </span>
      <span className="format-sep" />
      {TEXT_SIZES.map((s) => (
        <button
          key={s.id}
          type="button"
          className="format-btn format-size"
          aria-label={`글자 크기 ${s.label}`}
          title={`글자 크기 ${s.label}`}
          aria-pressed={state.fontSize === s.value}
          onPointerDown={keep}
          onClick={run(() =>
            apply((c) => (s.value === null ? c.unsetFontSize() : c.setFontSize(s.value))),
          )}
        >
          <span style={{ fontSize: s.id === 'small' ? 11 : s.id === 'large' ? 17 : 14 }}>가</span>
        </button>
      ))}
      {/* px로 직접: 조각마다 지금 크기에서 2px씩 */}
      <span className="format-px">
        <button
          type="button"
          className="format-btn"
          aria-label="글자 크기 2px 작게"
          title="글자 크기 2px 작게"
          disabled={Math.max(...pxs) <= TEXT_PX_MIN}
          onPointerDown={keep}
          onClick={stepPx(-TEXT_PX_STEP)}
        >
          −
        </button>
        <span className="format-px-value" title={px === null ? '글자 크기가 섞여 있다' : '글자 크기(px)'}>
          {px === null ? '섞임' : `${px}px`}
        </span>
        <button
          type="button"
          className="format-btn"
          aria-label="글자 크기 2px 크게"
          title="글자 크기 2px 크게"
          disabled={Math.min(...pxs) >= TEXT_PX_MAX}
          onPointerDown={keep}
          onClick={stepPx(TEXT_PX_STEP)}
        >
          +
        </button>
      </span>
    </div>
  )
}
