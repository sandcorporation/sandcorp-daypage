import { Selection, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import * as Y from 'yjs'
import { readTextBox, textBoxContent, textboxesMap, updateTextBox, type TextBox } from './doc'
import { clampToPage, LINE_GAP, PAGE_HEIGHT, PAGE_WIDTH, type Point } from './geometry'
import { hiddenGripSides, type GripSide } from './formatBarPlacement'
import { useFingerScrolls, usePageViewTransform } from './viewContext'
import { pressAction } from './penOnly'
import { boxHandleLayout, boxHandles, neighborRects, TEXT_INSET, type HitArea } from './boxHandles'
import { caretPoint, focusOnPress, handlePress, pressPlace, handleZone, passToPaper, type BoxPressInput, type BoxPressPlace, type HandlePressInput } from './boxPress'
import { useMediaQuery } from '../components/useIsPhone'
import { clientToPage, pageDeltaOf } from './viewTransform'
import { floatingCovers, visibleBounds } from './visibleArea'
import { textBoxExtensions } from './editorExtensions'
import { fontOf } from './fonts'
import { CharCounter } from './CharCounter'
import { FormatBar } from './FormatBar'
import { editingAfterBarClose, editingAfterPress, keptAfterFocus, keptRange, selectionBeforeKey, selectionOnOpen, type BarClose, type FocusTo, type Kept, type PressOn, type PressVia } from './formatScope'
import { clampBoxWidth, fitBoxInPage, nudgeBox, removeIfEmpty, shouldRemoveOnBlur, snapBoxPosition } from './textbox'
import type { ToolKind } from './tools'
import { PAN_START_EVENT } from './touchPan'
import type { EditPreview } from './useEditTools'
import { TEXT_DRAG_SLOP, usePendingEdit } from './pendingEdits'

/** '○○ 이어 쓰는 중'이 상자 오른쪽에 들어갈 화면 폭(px, 대략) */
const EDITING_LABEL_ROOM = 170
const PAGE = { width: PAGE_WIDTH, height: PAGE_HEIGHT }
const NO_SIDES: GripSide[] = []
const NO_RECTS: HitArea[] = []

/** 같은 지면의 다른 글 상자 자리(장 px, 모델 좌표 — neighborRects). offset*은 지면 배율·보기 회전 전의 값이다 */
function otherBoxRects(el: HTMLElement, at: { x: number; y: number }): HitArea[] {
  const others: HTMLElement[] = []
  for (const o of el.parentElement?.querySelectorAll<HTMLElement>(':scope > .textbox') ?? []) if (o !== el) others.push(o)
  return neighborRects(el, at, others)
}

type Props = {
  doc: Y.Doc
  tool: ToolKind
  scale: number
  readOnly: boolean
  origin: unknown
  /** 방금 만든 상자: 바로 입력 상태로 연다 */
  focusId: string | null
  onFocusHandled: () => void
  /** 내가 편집 중인 상자(Presence 용) */
  onEditing: (boxId: string | null) => void
  /** 다른 사람이 이어 쓰는 중인 상자 → 닉네임 목록 */
  editors: Map<string, { nickname: string; color: string }[]>
  /** 내 닉네임(내가 만든 빈 상자만 지우려고) */
  me: string
  /** 노트 색: 서식 막대의 글자 색에 함께 보인다 */
  noteColors?: string[]
  /** 선택 도구로 고른 글 상자(테두리로 보인다) */
  selectedTexts?: readonly string[]
  /** 선택 도구로 묶음을 끄는 동안의 미리보기: 고른 글 상자를 같은 만큼 옮겨 보인다 */
  editPreview?: EditPreview
  /** 글씨·선택 밖의 도구에서 (Tab으로 온) 글 상자를 고치려 할 때: 글씨 도구로 바꾼다(#325) */
  onEditText?: () => void
  /** 폭 손잡이의 넓힌 영역을 손가락·펜으로 끌지 않고 톡 누른 자리(장 px): 글씨 도구로 그 자리에 새 상자를 만든다(#383) */
  onPaperTap?: (p: Point, e: ReactPointerEvent<HTMLElement>) => void
}

const inputOf = (pointerType: string): BoxPressInput => (pointerType === 'mouse' ? 'mouse' : pointerType === 'pen' ? 'pen' : 'touch')

/** 글 상자의 손잡이(⠿·폭): 누를 때 초점을 가져가지 않는다(startDrag) */
const BOX_HANDLES = '.textbox-grip, .textbox-handle'

/** 쓰는 상자 밖에서 누른 곳의 종류(#325) */
function pressOnOutside(target: Element): PressOn {
  if (target.closest(BOX_HANDLES)) return 'other-grip'
  if (target.closest('[data-keeps-editing]')) return 'view-button'
  if (target.closest('.toolbar')) return 'tool'
  if (target.closest('.textbox')) return 'other-box'
  return 'paper'
}

/**
 * 글 상자를 쓰는 중에 마우스·터치로 보기 단추(돌리기·확대·잉크 색 등)를 누르면 초점을 편집기에 둔 채 단추 동작만 한다(#325).
 * 단추가 초점을 가져가면 편집 중으로 보이는 채 키가 단축키로 간다.
 */
function useKeepEditingOnViewButtons() {
  useEffect(() => {
    let via: PressVia = 'mouse'
    const onDown = (e: MouseEvent) => {
      if ('pointerType' in e) via = e.pointerType === 'mouse' ? 'mouse' : 'touch'
      const t = e.target
      if (!(t instanceof Element) || !t.closest('button')) return
      if (!(document.activeElement instanceof HTMLElement) || !document.activeElement.closest('.textbox-editor[contenteditable="true"]')) return
      if (editingAfterPress(pressOnOutside(t), via) === 'keep') e.preventDefault()
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('mousedown', onDown, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('mousedown', onDown, true)
    }
  }, [])
}

/** 글씨 도구가 아닐 때 이 키를 치면 글씨 도구로 바꿔 고친다(#325): Enter, 글자(한글 조합 포함), 지우기, Shift+화살표 */
function editsText(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false
  if (e.isComposing || e.key === 'Process' || e.key.length === 1) return true
  if (e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Delete') return true
  return e.shiftKey && e.key.startsWith('Arrow')
}

const noSubscribe = () => () => {}

/** 끄는 동안 이 상자가 옮겨 보일 거리. 문자열이라 같은 값이면 다시 그리지 않는다. */
function usePreviewOffset(preview: EditPreview | undefined, id: string): { dx: number; dy: number } {
  const subscribe = useCallback((fn: () => void) => (preview ? preview.subscribe(fn) : noSubscribe()), [preview])
  const key = useSyncExternalStore(subscribe, () => {
    const mv = preview?.move
    return mv && mv.texts.includes(id) ? `${mv.m[4]},${mv.m[5]}` : ''
  })
  if (!key) return { dx: 0, dy: 0 }
  const [dx, dy] = key.split(',').map(Number)
  return { dx, dy }
}

/**
 * 화면에 보이는 선택(문서 선택)을 편집기 상태로 옮긴다(selectionBeforeKey). 키보드로 고른 범위(Shift+화살표)는 브라우저가 먼저 바꾸고
 * 편집기는 selectionchange로 늦게 읽는다. 그 사이 초점이 떠나면 편집기는 그 선택을 버리고(#318), 그 사이 온 키는 옛 선택에 걸린다(#358).
 * ProseMirror는 keydown 때 밀린 글 변경만 읽고 밀린 선택 변경은 읽지 않는다.
 */
function syncDomSelection(view: EditorView, composing = view.composing) {
  const dom = window.getSelection()
  const inView = (n: Node | null | undefined): n is Node => !!n && view.dom.contains(n)
  const { doc, selection } = view.state
  const next = selectionBeforeKey({
    editor: { anchor: selection.anchor, head: selection.head },
    dom: dom && inView(dom.anchorNode) && inView(dom.focusNode) ? { anchor: view.posAtDOM(dom.anchorNode, dom.anchorOffset), head: view.posAtDOM(dom.focusNode, dom.focusOffset) } : null,
    composing,
  })
  if (next) view.dispatch(view.state.tr.setSelection(TextSelection.between(doc.resolve(next.anchor), doc.resolve(next.head))))
}

function useTextBoxes(doc: Y.Doc): TextBox[] {
  const [boxes, setBoxes] = useState<TextBox[]>([])
  useEffect(() => {
    const map = textboxesMap(doc)
    const read = () => setBoxes(Array.from(map.entries()).map(([id, m]) => readTextBox(id, m)))
    read()
    // 상자 속성(위치·폭) 변경만 다시 읽는다. 글 내용은 각 편집기가 직접 받는다.
    const onChange = (events: Y.YEvent<Y.AbstractType<unknown>>[]) => {
      if (events.some((e) => e.target === map || e.target.parent === map)) read()
    }
    map.observeDeep(onChange)
    return () => map.unobserveDeep(onChange)
  }, [doc])
  return boxes
}

export function TextLayer(props: Props) {
  const boxes = useTextBoxes(props.doc)
  useKeepEditingOnViewButtons()
  return (
    <>
      {boxes.map((box) => (
        <TextBoxView key={box.id} box={box} {...props} />
      ))}
    </>
  )
}

type ViewProps = Props & { box: TextBox }

function TextBoxView({
  box,
  doc,
  tool,
  scale,
  readOnly,
  origin,
  focusId,
  onFocusHandled,
  onEditing,
  editors,
  me,
  noteColors,
  selectedTexts,
  editPreview,
  onEditText,
  onPaperTap,
}: ViewProps) {
  const offset = usePreviewOffset(editPreview, box.id)
  const fingerScrolls = useFingerScrolls()
  const picked = tool === 'select' && !!selectedTexts?.includes(box.id)
  const fragment = textBoxContent(doc, box.id)
  const [focused, setFocused] = useState(false)
  // 서식 막대는 옮기기 손잡이를 (끌지 않고) 눌렀을 때만 연다. 키보드로 열었으면 막대 첫 단추로 초점을 옮긴다.
  const [formatOpen, setFormatOpen] = useState<false | 'pointer' | 'keyboard'>(false)
  const [drag, setDrag] = useState<{ x: number; y: number; width: number } | null>(null)
  // 편집기 콜백은 처음 만들 때 고정되므로 최신 값은 ref로 읽는다.
  const latest = useRef({ me, othersEditing: false, editsHere: true, onEditText })
  latest.current = { me, othersEditing: (editors.get(box.id) ?? []).length > 0, editsHere: tool === 'text' || tool === 'select', onEditText }
  const rootRef = useRef<HTMLDivElement>(null)
  const gripRef = useRef<HTMLButtonElement>(null)
  // 편집기·막대에서 곧장 손잡이로 갔을 때의 선택: 손잡이로 연 막대가 그 범위에 서식을 건다(#318). 그사이 글이 바뀌어도 같은 글자를 가리킨다(#322)
  const keptSelection = useRef<Kept | null>(null)
  // 상자 높이(장 px): 손잡이를 상자 아래·위 어디에 둘지 정한다(#306)
  const [boxHeight, setBoxHeight] = useState<number>(LINE_GAP)
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const measure = () => setBoxHeight(el.offsetHeight || LINE_GAP)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  type DragStart = {
    kind: 'move' | 'resize'
    client: { x: number; y: number }
    rect: { left: number; top: number }
    box: TextBox
    /** 마지막 포인터 위치(스크롤만 일어났을 때 다시 계산하려고) */
    last: { x: number; y: number }
    moved: number
    /** 포인터를 잡은 요소와 그 포인터(거둘 때 놓아 주려고) */
    target: HTMLElement
    pointerId: number
  }
  const dragStart = useRef<DragStart | null>(null)

  const editor = useEditor(
    {
      editable: !readOnly,
      extensions: textBoxExtensions(fragment),
      editorProps: {
        attributes: {
          class: 'textbox-editor',
          'aria-label': '글 상자',
          spellcheck: 'false',
          // 기록(지난 장)의 상자는 편집 칸이 아니라 읽기 전용으로 읽힌다
          ...(readOnly ? { 'aria-readonly': 'true' } : {}),
        },
        handleKeyDown: (view, event) => {
          // 서식·지우기 키가 방금 키보드로 고른 범위 전체에 걸리게 한다(#358). 한글 조합 중(229·Process)에는 건드리지 않는다.
          syncDomSelection(view, view.composing || event.isComposing || event.keyCode === 229 || event.key === 'Process')
          // 펜 등 다른 도구에서 Tab으로 온 상자: 고치려는 키면 글씨 도구로 바꾼다(손잡이·Shift+화살표가 산다). Enter는 바꾸기만 한다.
          const { editsHere, onEditText: toText } = latest.current
          if (editsHere || !toText || !editsText(event)) return false
          toText()
          if (event.key !== 'Enter') return false
          event.preventDefault()
          return true
        },
      },
      onFocus: () => {
        setFocused(true)
        onEditing(box.id)
      },
      onBlur: ({ editor: e, event }) => {
        syncDomSelection(e.view)
        keptSelection.current = keptAfterFocus(focusTo(event.relatedTarget), e.state)
        // 초점이 이 상자의 서식 막대로 가면 편집은 이어진다(키보드로 막대를 쓰는 동안). 마우스·터치로 누른 보기 단추·손잡이는
        // 초점을 가져가지 않으므로(useKeepEditingOnViewButtons·startDrag) 여기 오는 것은 키보드 이동이거나 편집을 마칠 곳이다(#325).
        if (editingAfterPress(pressOn(event.relatedTarget), 'keyboard') === 'keep') return
        leaveEditing()
      },
    },
    [fragment, readOnly],
  )

  function inFormatBar(target: EventTarget | null) {
    const bar = rootRef.current?.querySelector('.format-bar')
    return !!bar && target instanceof Node && bar.contains(target)
  }

  function pressOn(target: EventTarget | null): PressOn {
    if (!(target instanceof Element)) return 'paper'
    if (target.closest(BOX_HANDLES) && rootRef.current?.contains(target)) return 'grip'
    if (rootRef.current?.querySelector('.textbox-editor')?.contains(target)) return 'editor'
    if (inFormatBar(target)) return 'format-bar'
    return pressOnOutside(target)
  }

  /** 이 상자 안을 누른 곳(#377). 서식 막대는 막대가 맡는다(null) */
  function placeOf(target: Element, clientX: number, clientY: number): BoxPressPlace | null {
    if (inFormatBar(target)) return null
    if (target.closest('.textbox-grip')) return 'grip'
    if (target.closest('.textbox-handle')) return 'width-handle'
    const content = rootRef.current?.querySelector('.textbox-editor')
    // 글 줄의 맞는 영역은 편집기 위·아래로 넘친다: 편집기 밖을 누른 것이면 테두리다(#383)
    if (content?.contains(target)) return pressPlace('editor', { x: clientX, y: clientY }, content.getBoundingClientRect())
    return 'frame'
  }

  /** 편집기에 초점을 주고 누른 자리(화면 px)에서 가장 가까운 글자 자리에 커서를 둔다(#377). */
  function focusNearest(clientX: number, clientY: number) {
    if (!editor) return
    const { view: ev } = editor
    // 편집기 좌우 글 여백 안으로 1px 들인다(보기를 돌려도 같은 거리)
    const at = caretPoint({ x: clientX, y: clientY }, ev.dom.getBoundingClientRect(), (TEXT_INSET - 1) * scale)
    const hit = ev.posAtCoords({ left: at.x, top: at.y })
    const content = ev.state.doc
    const sel = hit ? TextSelection.near(content.resolve(hit.pos)) : Selection.atEnd(content)
    ev.dispatch(ev.state.tr.setSelection(sel))
    ev.focus()
  }

  // 손가락으로 테두리를 톡 누른 것(뗄 때 초점을 준다: 둘째 손가락이 닿거나 끌면 화면 옮기기다)
  const frameTap = useRef<{ id: number; x: number; y: number } | null>(null)

  /** 편집기 밖 상자 테두리·여백을 누르면 이 상자 편집기로 초점을 준다: 초점이 body로 가 친 글이 사라지지 않는다(#377). */
  function pressFrame(e: ReactPointerEvent<HTMLDivElement>) {
    frameTap.current = null
    if (!ownsPointer || !(e.target instanceof Element) || e.button > 0) return
    const place = placeOf(e.target, e.clientX, e.clientY)
    if (!place) return
    const input = inputOf(e.pointerType)
    if (focusOnPress(place, input, fingerScrolls) !== 'nearest') return
    // 마우스 누름의 기본 동작(초점을 누른 곳 = 초점 받을 수 없는 상자 → body로)을 막는다
    e.preventDefault()
    if (input === 'touch') frameTap.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
    else focusNearest(e.clientX, e.clientY)
  }

  function releaseFrame(e: ReactPointerEvent<HTMLDivElement>) {
    const tap = frameTap.current
    frameTap.current = null
    if (!tap || tap.id !== e.pointerId || e.type === 'pointercancel') return
    if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < TEXT_DRAG_SLOP) focusNearest(e.clientX, e.clientY)
  }

  function focusTo(target: EventTarget | null): FocusTo {
    if (target instanceof Node && target === gripRef.current) return 'grip'
    const content = rootRef.current?.querySelector('.textbox-editor')
    if (inFormatBar(target) || (target instanceof Node && !!content?.contains(target))) return 'editing'
    return 'elsewhere'
  }

  /** 편집기와 서식 막대 밖으로 초점이 나갔다: 편집을 마친다. */
  function leaveEditing() {
    // 문서 선택(캐럿)이 편집기 안에 남으면 초점이 단추에 있어도 친 글자가 이 상자로 들어간다(#318). 편집기의 선택 상태는 그대로다.
    const sel = window.getSelection()
    const content = rootRef.current?.querySelector('.textbox-editor')
    if (sel?.anchorNode && content?.contains(sel.anchorNode)) sel.removeAllRanges()
    setFocused(false)
    setFormatOpen(false)
    onEditing(null)
    // 내가 만든 빈 상자이고 다른 사람이 쓰고 있지 않으면 지운다.
    window.setTimeout(() => {
      const { me: mine, othersEditing } = latest.current
      if (shouldRemoveOnBlur(doc, box.id, mine, othersEditing)) removeIfEmpty(doc, box.id, origin)
    }, 0)
  }

  /**
   * 서식 막대를 닫는다(#336). 막대가 통째로 내려가면 focusout도 blur도 오지 않으므로 닫힌 까닭으로 편집을 이어 갈지(초점을 편집기로)
   * 마칠지(편집 중 모양을 지운다) 여기서 정한다.
   */
  function closeFormat(why: BarClose, via: PressVia) {
    setFormatOpen(false)
    if (editingAfterBarClose(why, via) === 'keep') editor?.view.focus()
    else if (focused) leaveEditing()
  }

  // 손잡이는 누를 때 초점을 가져가지 않으므로(startDrag) 다른 상자의 손잡이를 눌러도 focusout이 오지 않는다(#343).
  // 쓰는 동안 손잡이 누름을 지켜보다가 편집을 마칠 곳이면 이 상자(편집기·막대)의 초점을 놓는다: blur·focusout이 편집을 마친다.
  const pressOnNow = useRef(pressOn)
  pressOnNow.current = pressOn
  const fingerScrollsNow = useRef(fingerScrolls)
  fingerScrollsNow.current = fingerScrolls
  useEffect(() => {
    if (!focused) return
    const onDown = (e: PointerEvent) => {
      const t = e.target
      if (!(t instanceof Element) || !t.closest(BOX_HANDLES)) return
      // 화면만 옮기는 손가락은 지면에서 옮길 때처럼 편집을 그대로 둔다(#357)
      if (pressAction(e.pointerType, fingerScrollsNow.current, 'handle') === 'pan') return
      if (editingAfterPress(pressOnNow.current(t), e.pointerType === 'mouse' ? 'mouse' : 'touch') === 'keep') return
      const active = document.activeElement
      if (active instanceof HTMLElement && rootRef.current?.contains(active)) active.blur()
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [focused])

  // 상자가 지워지거나 장이 바뀌어 이 상자가 내려가면 편집을 마친다(#336)
  const editingNow = useRef({ focused, onEditing })
  editingNow.current = { focused, onEditing }
  useEffect(
    () => () => {
      if (editingNow.current.focused) editingNow.current.onEditing(null)
    },
    [],
  )

  useEffect(() => {
    if (editor && focusId === box.id) {
      editor.commands.focus('end')
      onFocusHandled()
    }
  }, [editor, focusId, box.id, onFocusHandled])

  const interactive = !readOnly && (tool === 'text' || tool === 'select')
  // 다른 도구에서 Tab으로 온 상자: 고칠 길을 읽어 준다(#325)
  const hint = !readOnly && !interactive && !!onEditText
  useEffect(() => {
    const content = rootRef.current?.querySelector('.textbox-editor')
    if (!content) return
    if (hint) content.setAttribute('aria-description', 'Enter나 글자를 치면 글씨 도구로 바꿔 고쳐요')
    else content.removeAttribute('aria-description')
  }, [hint, editor])
  // 상자가 포인터를 직접 받는지. 선택 도구에서는 몸통을 누르면 지면(선택 도구)이 고르고 옮긴다(다른 획·글 상자와 섞어 고르게).
  // 손잡이·폭 조절은 늘 상자가 처리한다.
  const ownsPointer = interactive && (tool !== 'select' || focused)
  // 손잡이는 고른 상자에만 늘 보이고, 나머지는 마우스를 올릴 때만(손가락·펜에서는 숨는다, #326)
  const canHover = useMediaQuery('(hover: hover)')
  const handles = boxHandles({ interactive, canHover, focused, picked, formatOpen: !!formatOpen, dragging: !!drag })

  // 내가 쓰는 동안 줄이 늘어 장 아래로 넘치면 상자를 칸 단위로 끌어올린다.
  // (장 밖은 잘려서 다른 사람에게 보이지 않는다. 옮긴 위치는 동기화된다.)
  useEffect(() => {
    const content = rootRef.current?.querySelector<HTMLElement>('.textbox-editor')
    if (!focused || readOnly || !content) return
    const check = () => {
      const next = fitBoxInPage(box.y, content.offsetHeight)
      if (next !== box.y) updateTextBox(doc, box.id, { y: next }, origin)
    }
    check()
    const observer = new ResizeObserver(check)
    observer.observe(content)
    return () => observer.disconnect()
  }, [focused, readOnly, box.y, box.id, doc, origin])
  useEffect(() => {
    if (!interactive && formatOpen) closeFormat('tool', 'keyboard')
  })

  function toggleFormat(via: 'pointer' | 'keyboard') {
    if (!editor || readOnly) return
    if (formatOpen) return closeFormat('grip', via === 'pointer' ? 'mouse' : 'keyboard')
    // 마우스로 누른 손잡이는 초점을 가져가지 않아 blur가 오지 않는다: 방금 키보드로 고른 범위를 여기서 읽는다(#358)
    syncDomSelection(editor.view)
    // 서식은 편집기에 적용되므로, 열 때 아직 편집 중이 아니면 편집을 시작한다: 편집기에서 곧장 손잡이로 왔으면 그때 고른 범위,
    // 아니면 글 끝에서(#318). commands.focus는 한 프레임 늦게 초점을 가져가 키보드로 연 막대의 초점을 빼앗으므로 바로 준다.
    if (!editor.isFocused) {
      const { doc: content, selection } = editor.state
      const at = selectionOnOpen({
        focused: false,
        current: selection,
        kept: keptRange(editor.state, keptSelection.current),
        start: Selection.atStart(content).from,
        end: Selection.atEnd(content).to,
      })
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.between(content.resolve(at.from), content.resolve(at.to))))
      editor.view.focus()
    }
    setFormatOpen(via)
  }
  const x = (drag?.x ?? box.x) + offset.dx
  const y = (drag?.y ?? box.y) + offset.dy
  const width = drag?.width ?? box.width
  const others = editors.get(box.id) ?? []
  const view = usePageViewTransform()
  // 손잡이는 장 네 귀퉁이·네 변 어디의 상자에서도 장 안에 둔다(장 밖은 잘린다, #301·#306).
  // 쪽은 화면 방향으로 고르고(보기를 돌려도 화면 왼쪽부터), 쓰는 상자는 화면에서 가리는 쪽(머리글·도구 막대·칩·보기 칸, 지면 칸 밖)을 건너뛴다(#308).
  // 폭 손잡이(몸·넓힌 누르는 영역)와 ⠿는 서로와 옆 상자 글을 덮지 않는다(#342·#349, boxHandleLayout). 옆 상자 자리는 손잡이가 살아 있을 때 잰다:
  // 늘 보이는 상자는 그릴 때마다, 마우스를 올려야 보이는 상자는 올릴 때.
  const [neighbors, setNeighbors] = useState<HitArea[]>(NO_RECTS)
  const measureNeighbors = useCallback(() => {
    const el = rootRef.current
    if (!el) return
    const next = otherBoxRects(el, { x, y })
    setNeighbors((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
  }, [x, y])
  useEffect(() => {
    if (handles === 'shown') measureNeighbors()
  })
  const [gripHidden, setGripHidden] = useState<GripSide[]>([])
  const layout = boxHandleLayout({
    box: { x, y, width, height: boxHeight },
    scale,
    page: PAGE,
    view,
    hidden: focused ? gripHidden : NO_SIDES,
    neighbors: neighbors.map((r) => ({ ...r, left: r.left - x, top: r.top - y })),
  })
  const { grip, body: widthBody, hit: widthHit, clearRight } = layout
  const measureGrip = focused && interactive
  useEffect(() => {
    if (!measureGrip) return
    let raf = 0
    const measure = () => {
      raf = 0
      const el = rootRef.current
      const frame = el?.closest('.page-frame')
      if (!el || !frame) return
      const f = frame.getBoundingClientRect()
      const area = { frame: { left: f.left, top: f.top }, bounds: visibleBounds(el, 0), covers: floatingCovers() }
      const hidden = hiddenGripSides({ x, y, width, height: boxHeight }, scale, PAGE, view, area, clearRight)
      setGripHidden((prev) => (prev.join() === hidden.join() ? prev : hidden))
    }
    const onMove = () => {
      if (!raf) raf = requestAnimationFrame(measure)
    }
    measure()
    window.addEventListener('scroll', onMove, { capture: true, passive: true })
    window.addEventListener('resize', onMove)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', onMove, { capture: true })
      window.removeEventListener('resize', onMove)
    }
  }, [measureGrip, x, y, width, boxHeight, scale, view, clearRight])
  // 아무도 쓰지 않는 빈 상자는 보이지 않게 둔다(나갔다 들어와 남은 상자 등).
  // 포커스는 받을 수 있어야 하므로 visibility 대신 투명도로 숨긴다.
  const empty = useEditorState({ editor, selector: ({ editor: e }) => e?.isEmpty ?? false })
  const idleEmpty = empty && !focused && focusId !== box.id && others.length === 0 && !drag

  function frameRect(): { left: number; top: number } {
    const frame = rootRef.current?.closest('.page-frame')
    const r = frame?.getBoundingClientRect()
    return { left: r?.left ?? 0, top: r?.top ?? 0 }
  }

  /** 장 기준으로 끄는 위치를 다시 잡는다. 누른 채 스크롤해도 포인터를 따라간다. */
  function applyDrag() {
    const s = dragStart.current
    if (!s) return
    const { dx, dy } = pageDeltaOf(view, s.client, s.rect, s.last, frameRect(), scale)
    s.moved = Math.max(s.moved, Math.hypot(dx, dy) * scale)
    if (s.kind === 'move') setDrag({ x: s.box.x + dx, y: s.box.y + dy, width: s.box.width })
    else setDrag({ x: s.box.x, y: s.box.y, width: clampBoxWidth(s.box.width + dx, s.box.x) })
  }

  // 끄는 동안 일어난 스크롤(창·장 가로 스크롤 모두)에도 위치를 다시 잡는다.
  // 손가락 스크롤·핀치가 시작되면(지면이 PAN_START_EVENT를 띄운다) 끌기를 거둔다.
  useEffect(() => {
    if (!drag) return
    const onScroll = () => applyDrag()
    const frame = rootRef.current?.closest('.page-frame')
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    frame?.addEventListener(PAN_START_EVENT, cancelDrag)
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true })
      frame?.removeEventListener(PAN_START_EVENT, cancelDrag)
    }
  })

  // 테두리를 누른 손가락에 둘째 손가락이 닿아 화면 옮기기·확대가 되면 그 톡은 거둔다(#377)
  useEffect(() => {
    const frame = rootRef.current?.closest('.page-frame')
    const drop = () => {
      frameTap.current = null
    }
    frame?.addEventListener(PAN_START_EVENT, drop)
    return () => frame?.removeEventListener(PAN_START_EVENT, drop)
  }, [])

  usePendingEdit(() => {
    const s = dragStart.current
    dragStart.current = null
    return s && { kind: 'text', moved: s.moved }
  })

  /** 손잡이를 누른 입력·자리(#383): 뗄 때 끌지 않은 톡이면 무엇을 할지 handlePress로 정한다 */
  const handlePressAt = useRef<Omit<HandlePressInput, 'dragged'> | null>(null)

  function handlePressOf(handle: 'grip' | 'width', e: ReactPointerEvent<HTMLElement>): Omit<HandlePressInput, 'dragged'> {
    const p = { x: e.clientX, y: e.clientY }
    const own = grip.side === 'inside' && handle === 'grip' ? undefined : rootRef.current?.getBoundingClientRect()
    return {
      handle,
      input: inputOf(e.pointerType),
      zone: handleZone(p, e.currentTarget.getBoundingClientRect(), own),
      tool: tool === 'text' ? 'text' : 'select',
      editing: focused,
    }
  }

  function pressHandle(handle: 'grip' | 'width', e: ReactPointerEvent<HTMLElement>) {
    handlePressAt.current = null
    if (pressAction(e.pointerType, fingerScrolls, 'handle') === 'pan') return
    const at = handlePressOf(handle, e)
    // 마우스로 넓힌 영역을 누르면 손잡이가 아니라 지면 누름이다: 지면 도구가 맡는다(PageView, #383)
    if (handlePress({ ...at, dragged: false }) === 'paper') {
      passToPaper(e.nativeEvent)
      return
    }
    handlePressAt.current = at
    startDrag(handle === 'grip' ? 'move' : 'resize', e)
  }

  function releaseHandle(e: ReactPointerEvent<HTMLElement>) {
    const at = handlePressAt.current
    handlePressAt.current = null
    // 끌었으면 endDrag가 옮기기·폭을 쓰고 false
    if (!endDrag(e) || !at) return
    const what = handlePress({ ...at, dragged: false })
    if (what === 'format') toggleFormat('pointer')
    else if (what === 'focus') focusNearest(e.clientX, e.clientY)
    else if (what === 'new-box') onPaperTap?.(clampToPage(clientToPage(view, e.clientX, e.clientY, frameRect(), scale)), e)
  }

  function cancelHandle() {
    handlePressAt.current = null
    cancelDrag()
  }

  /** 마우스를 올린 자리에 맞는 커서: 넓힌 영역은 지면이라 폭 커서를 보이지 않는다(#383) */
  function hoverWidth(e: ReactPointerEvent<HTMLElement>) {
    if (e.pointerType !== 'mouse' || dragStart.current) return
    const paper = handlePress({ ...handlePressOf('width', e), dragged: false }) === 'paper'
    e.currentTarget.style.cursor = paper ? 'inherit' : ''
  }

  function startDrag(kind: 'move' | 'resize', e: ReactPointerEvent<HTMLElement>) {
    // 손가락이 화면만 옮기는 동안은 손잡이를 끌지 않고 지면(PageView)에 맡긴다(#357)
    if (pressAction(e.pointerType, fingerScrolls, 'handle') === 'pan') return
    e.preventDefault()
    // 손가락은 지면(PageView)에도 알린다: 두 번째 손가락이 닿으면 지면이 스크롤·핀치를 맡고 우리는 끌기를 거둔다.
    if (e.pointerType !== 'touch') e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    const client = { x: e.clientX, y: e.clientY }
    dragStart.current = { kind, client, rect: frameRect(), box, last: client, moved: 0, target: e.currentTarget, pointerId: e.pointerId }
    setDrag({ x: box.x, y: box.y, width: box.width })
  }

  /** 끌기를 결과 없이 거둔다(손가락 스크롤이 시작됐거나 브라우저가 포인터를 가져갔을 때). */
  function cancelDrag() {
    const s = dragStart.current
    dragStart.current = null
    setDrag(null)
    if (!s) return
    try {
      s.target.releasePointerCapture(s.pointerId)
    } catch {
      // 이미 놓였으면 그만
    }
  }

  function moveDrag(e: ReactPointerEvent<HTMLElement>) {
    const s = dragStart.current
    if (!s) return
    s.last = { x: e.clientX, y: e.clientY }
    applyDrag()
  }

  /** 끌기를 마친다. 손잡이를 끌지 않고 눌렀다 뗐으면 true(클릭으로 본다). */
  function endDrag(e?: ReactPointerEvent<HTMLElement>): boolean {
    const s = dragStart.current
    dragStart.current = null
    setDrag(null)
    if (!s) return false
    if (e) s.last = { x: e.clientX, y: e.clientY }
    // 놓는 순간의 위치를 장 기준으로 직접 계산한다(렌더 상태는 한 박자 늦을 수 있다).
    const { dx, dy } = pageDeltaOf(view, s.client, s.rect, s.last, frameRect(), scale)
    const moved = Math.max(s.moved, Math.hypot(dx, dy) * scale)
    // 장 위에서 거의 움직이지 않았으면 클릭으로 보고 쓰지 않는다(스크롤로 옮겨진 것도 움직인 것).
    if (moved < TEXT_DRAG_SLOP) return !!e
    if (s.kind === 'move') {
      const p = snapBoxPosition({ x: s.box.x + dx, y: s.box.y + dy }, s.box.width)
      if (p.x !== s.box.x || p.y !== s.box.y) updateTextBox(doc, box.id, { x: p.x, y: p.y }, origin)
    } else {
      const width = clampBoxWidth(s.box.width + dx, s.box.x)
      if (width !== s.box.width) updateTextBox(doc, box.id, { width }, origin)
    }
    return false
  }

  return (
    <div
      className={`textbox${focused ? ' is-focused' : ''}${interactive ? ' is-interactive' : ''}${tool === 'select' ? ' is-select' : ''}${picked ? ' is-picked' : ''}${idleEmpty ? ' is-idle-empty' : ''}${handles === 'hidden' ? '' : ` handles-${handles}`}`}
      ref={rootRef}
      data-box-id={box.id}
      onPointerEnter={handles === 'hover' ? measureNeighbors : undefined}
      {...(ownsPointer ? { 'data-page-ui': '' } : {})}
      style={{
        left: x,
        top: y,
        width,
        color: box.color,
        fontFamily: fontOf(box.font).family,
        fontSize: box.fontSize,
        lineHeight: `${LINE_GAP}px`,
        borderColor: others[0]?.color,
      }}
      onPointerDown={pressFrame}
      onPointerMove={moveDrag}
      onPointerUp={(e) => {
        endDrag(e)
        releaseFrame(e)
      }}
      onPointerCancel={(e) => {
        cancelDrag()
        releaseFrame(e)
      }}
    >
      {others.length > 0 && (
        <span
          className={`textbox-editing${x + width + EDITING_LABEL_ROOM / scale > PAGE_WIDTH ? ' below' : ''}`}
          style={{ color: others[0].color, transform: `scale(${1 / scale})` }}
        >
          {others.map((o) => o.nickname).join(', ')} 이어 쓰는 중
        </span>
      )}
      {formatOpen && editor && !readOnly && <FormatBar
          editor={editor}
          scale={scale}
          noteColors={noteColors}
          baseSize={box.fontSize}
          autoFocus={formatOpen === 'keyboard'}
          onClose={() => closeFormat('escape', 'keyboard')}
          onFocusOut={(to) => {
            keptSelection.current = keptAfterFocus(focusTo(to), editor.state)
            // 막대에서 편집기로 돌아가면 편집 중 그대로, 그 밖으로 나가면 편집을 마친다
            if (!(to instanceof Node && editor.view.dom.contains(to))) closeFormat('outside', 'keyboard')
          }}
        />}
      {interactive && (
        <button
          ref={gripRef}
          type="button"
          className="textbox-grip"
          data-page-ui=""
          data-side={grip.side}
          aria-label="글 상자 옮기기·서식 (끌어서 옮기기, 눌러서 서식)"
          title="끌어서 옮기기 · 눌러서 서식 · 화살표 키로 한 칸씩"
          style={{ left: grip.x, top: grip.y, height: grip.height, transform: `scale(${1 / scale})` }}
          aria-expanded={!!formatOpen}
          onPointerDown={(e) => pressHandle('grip', e)}
          onPointerMove={moveDrag}
          onPointerUp={releaseHandle}
          onPointerCancel={cancelHandle}
          onBlur={() => {
            // 손잡이에서 다른 곳으로 가면 남긴 선택을 버린다(편집기로 돌아가면 편집기의 선택이 살아 있다)
            keptSelection.current = null
          }}
          onClick={(e) => {
            // 키보드(Enter·Space)로 누른 경우. 마우스·터치는 pointerup에서 처리한다.
            if (e.detail === 0) toggleFormat('keyboard')
          }}
          onKeyDown={(e) => {
            const next = nudgeBox(box, e.key)
            if (!next) return
            e.preventDefault()
            if (next.x !== box.x || next.y !== box.y) updateTextBox(doc, box.id, next, origin)
          }}
        >
          <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
            {[3, 8, 13].flatMap((cy) => [2, 8].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.6" fill="currentColor" />))}
          </svg>
        </button>
      )}
      <EditorContent editor={editor} />
      {focused && editor && !readOnly && <CharCounter editor={editor} scale={scale} />}
      {interactive && (
        <span
          className="textbox-handle"
          data-page-ui=""
          style={
            {
              left: widthBody.left,
              top: widthBody.top,
              transform: `scale(${1 / scale})`,
              '--hit-left': `${widthHit.left}px`,
              '--hit-top': `${widthHit.top}px`,
              '--hit-width': `${widthHit.width}px`,
              '--hit-height': `${widthHit.height}px`,
            } as CSSProperties
          }
          role="separator"
          aria-orientation="vertical"
          aria-label="글 상자 폭 조절"
          onPointerDown={(e) => pressHandle('width', e)}
          onPointerMove={(e) => {
            hoverWidth(e)
            moveDrag(e)
          }}
          onPointerUp={releaseHandle}
          onPointerCancel={cancelHandle}
        />
      )}
    </div>
  )
}
