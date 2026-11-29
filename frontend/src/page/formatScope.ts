import type { ChainedCommands, Editor } from '@tiptap/core'
import type { Mark } from '@tiptap/pm/model'
import { Selection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition, ySyncPluginKey, type SyncPluginState } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { resolveFontSize } from './textStyle'

export type FormatScope = { from: number; to: number } | null

/**
 * 서식 단추가 걸릴 범위(#301). 글을 골랐으면 고른 범위, 커서가 접혀 있으면(⠿로 열었거나 글 사이를 눌렀으면) 상자 글 전체.
 * 상자에 글이 없으면 null: 다음에 칠 글에 걸린다(저장 마크).
 */
export function formatScope(state: EditorState): FormatScope {
  const { selection, doc } = state
  if (!selection.empty) return { from: selection.from, to: selection.to }
  if (!doc.textContent) return null
  return { from: Selection.atStart(doc).from, to: Selection.atEnd(doc).to }
}

/** 서식 막대를 연 길: 마우스·손가락으로(편집기에 초점이 남아 있다), 키보드로(손잡이 Enter, 초점이 막대 단추로 간다) */
export type FormatOpenedBy = 'pointer' | 'keyboard'

/**
 * 서식 단추를 누른 뒤 초점이 있을 자리(#324). 마우스로 연 막대는 편집기로 돌려 이어 쓰게 하고,
 * 키보드로 연 막대는 누른 단추에 남겨 Tab으로 다음 서식을 이어 걸게 한다.
 */
export function focusAfterFormat(openedBy: FormatOpenedBy): 'editor' | 'button' {
  return openedBy === 'keyboard' ? 'button' : 'editor'
}

/**
 * 서식 명령을 서식이 걸릴 범위에 건다: 커서가 접혀 있으면 상자 글 전체를 잠깐 골라 걸고 커서를 제자리로 돌린다(#301).
 * 고른 범위는 그대로 남는다(막대를 닫으면 편집기에 그 범위가 돌아온다, #318).
 * 초점은 막대를 연 길에 따른다(focusAfterFormat, #324).
 */
export function applyInScope(editor: Editor, cmd: (c: ChainedCommands) => ChainedCommands, openedBy: FormatOpenedBy = 'pointer'): void {
  const sel = editor.state.selection
  const scope = formatScope(editor.state)
  const chain = focusAfterFormat(openedBy) === 'editor' ? editor.chain().focus() : editor.chain()
  if (scope && sel.empty) cmd(chain.setTextSelection(scope)).setTextSelection(sel.from).run()
  else cmd(chain).run()
}

export type Range = { from: number; to: number }

/** 고른 범위: 고르기 시작한 곳(anchor)과 지금 끝(head) */
export type Ends = { anchor: number; head: number }

/**
 * 편집기가 키를 받기 전·초점을 내주기 전에 쓸 선택(#318·#358). null이면 편집기 선택을 그대로 쓴다.
 * 키보드로 고른 범위(Shift+화살표)는 브라우저가 화면 선택을 먼저 바꾸고 편집기는 selectionchange로 늦게 읽는다.
 * 그 전에 온 키(Ctrl+B 등)·초점 이동은 편집기의 옛 선택(접힌 커서·한 글자)에 걸리므로, 화면 선택이 편집기 안에 있고 다르면 화면 선택을 쓴다.
 * 한글 조합 중에는 화면 선택이 조합 글자를 따라가므로 건드리지 않는다(편집기가 조합을 마친 뒤 읽는다).
 */
export function selectionBeforeKey(o: { editor: Ends; dom: Ends | null; composing: boolean }): Ends | null {
  if (o.composing || !o.dom) return null
  if (o.dom.anchor === o.editor.anchor && o.dom.head === o.editor.head) return null
  return o.dom
}

/** 편집기(또는 서식 막대)를 떠난 초점이 간 곳: 그 상자의 손잡이, 편집기·막대, 그 밖 */
export type FocusTo = 'grip' | 'editing' | 'elsewhere'

/**
 * 남긴 선택(#318·#322). 상자 글이 공유 문서에 묶여 있으면 Y 상대 위치로 남겨, 그사이 글이 바뀌어도(남의 편집·되돌리기·서버 갱신)
 * 같은 글자를 가리킨다: 시작은 범위 첫 글자에, 끝은 범위 끝 글자에 붙는다(범위 바로 앞·뒤에 친 글은 범위에 들지 않는다).
 * 묶여 있지 않으면 절대 위치.
 */
export type Kept = { from: Y.RelativePosition; to: Y.RelativePosition } | Range

function bindingOf(state: EditorState) {
  return (ySyncPluginKey.getState(state) as SyncPluginState | undefined)?.binding
}

/**
 * 초점이 옮겨 갈 때 막대를 열면 쓸 선택을 남길지(#318). 편집기·막대에서 곧장 그 상자의 손잡이로 갔으면(Shift+Tab)
 * 떠날 때의 선택을 남긴다. 편집기로 돌아가면 편집기의 선택이 살아 있고, 그 밖으로 가면 버린다.
 */
export function keptAfterFocus(to: FocusTo, state: EditorState): Kept | null {
  if (to !== 'grip') return null
  const { from, to: end } = state.selection
  const binding = bindingOf(state)
  if (!binding) return { from, to: end }
  const at = (pos: number, assoc: 0 | -1) => {
    // y-tiptap은 왼쪽 글자에 붙는 위치(assoc −1)를 준다. 시작은 오른쪽 글자(범위 첫 글자)에 붙인다.
    const left = absolutePositionToRelativePosition(pos, binding.type, binding.mapping)
    if (assoc < 0) return left
    const abs = Y.createAbsolutePositionFromRelativePosition(left, binding.doc)
    return abs ? Y.createRelativePositionFromTypeIndex(abs.type, abs.index, 0) : left
  }
  return { from: at(from, 0), to: at(end, -1) }
}

/**
 * 남긴 선택이 지금 글에서 가리키는 범위(#322). 범위 글자가 모두 지워졌으면 그 자리 접힌 커서, 위치를 못 찾으면 null(글 끝 커서로).
 */
export function keptRange(state: EditorState, kept: Kept | null): Range | null {
  if (!kept) return null
  if (typeof kept.from === 'number' && typeof kept.to === 'number') return { from: kept.from, to: kept.to }
  const binding = bindingOf(state)
  if (!binding) return null
  const abs = (rel: Y.RelativePosition) => relativePositionToAbsolutePosition(binding.doc, binding.type, rel, binding.mapping)
  const from = abs(kept.from as Y.RelativePosition)
  const to = abs(kept.to as Y.RelativePosition)
  if (from === null || to === null) return null
  return from < to ? { from, to } : { from: to, to }
}

/**
 * 글 상자를 쓰는 중에 누르거나 초점이 옮겨 간 곳(#325). 보기 단추는 보기 칸(돌리기·확대 등)과 잉크 색·굵기처럼
 * 쓰는 글을 바꾸지 않는 화면 단추(`[data-keeps-editing]`), 도구는 도구 막대의 그리기 도구.
 * `grip`은 이 상자의 손잡이(⠿·폭), `other-grip`은 다른 상자의 손잡이(#343), `other-box`는 다른 상자의 글.
 */
export type PressOn = 'editor' | 'format-bar' | 'grip' | 'other-grip' | 'view-button' | 'tool' | 'other-box' | 'paper'
export type PressVia = 'mouse' | 'touch' | 'keyboard'

/**
 * 누른 뒤 그 상자 편집을 이어 가나(keep: 초점·캐럿이 편집기나 그 서식 막대에 남는다), 마치나(leave: 편집 중 모양을 지우고 캐럿을 거둔다).
 * 마우스·터치로 보기 단추·손잡이를 누르면 초점을 편집기에 둔 채 단추 동작만 한다. 키보드로 초점을 옮겨 나가면(Tab) 마친다:
 * 초점을 편집기로 되돌리면 Tab으로 나갈 수 없다. 어느 쪽이든 「편집 중으로 보이는데 키가 단축키로 가는」 상태는 없다.
 * 손잡이는 누를 때 초점을 가져가지 않으므로(끌기) 쓰는 상자가 누를 때 이 결과를 적용한다: 다른 상자의 손잡이면 마친다(#343).
 */
export function editingAfterPress(on: PressOn, via: PressVia): 'keep' | 'leave' {
  if (on === 'editor' || on === 'format-bar') return 'keep'
  if (on === 'grip' || on === 'view-button') return via === 'keyboard' ? 'leave' : 'keep'
  return 'leave'
}

/**
 * 서식 막대가 닫힌 까닭(#336): Esc, 손잡이를 다시 누름, 도구를 바꿈(글씨·선택 밖으로), 초점이 상자 밖으로 나감, 상자가 지워짐, 장이 바뀜.
 */
export type BarClose = 'escape' | 'grip' | 'tool' | 'outside' | 'box-removed' | 'page-replaced'

/**
 * 막대가 닫힌 뒤 그 상자 편집을 이어 가나(keep: 초점을 편집기로 돌린다), 마치나(leave: 편집 중 모양을 지운다).
 * 막대가 통째로 내려가면 막대의 focusout도 편집기의 blur도 오지 않으므로 닫는 쪽이 이 결과를 적용한다.
 * 어느 쪽이든 「편집 중으로 보이는데 초점이 body에 있어 키가 단축키로 가는」 상태는 없다.
 */
export function editingAfterBarClose(why: BarClose, via: PressVia): 'keep' | 'leave' {
  if (why === 'escape') return 'keep'
  if (why === 'grip') return editingAfterPress('grip', via)
  return 'leave'
}

/**
 * 손잡이로 막대를 열 때 편집기에 둘 선택(#318). 편집기에 초점이 남아 있으면(마우스로 손잡이를 누르면 남는다) 지금 선택,
 * 편집기에서 곧장 손잡이로 왔으면 남긴 선택(keptRange로 지금 글에 옮긴 것, 글 밖이면 자른다), 그 밖에는 글 끝 커서.
 * 서식이 걸릴 범위는 이 선택으로 정해진다(formatScope): 고른 범위면 그 범위, 접힌 커서면 상자 글 전체.
 */
export function selectionOnOpen(o: { focused: boolean; current: Range; kept: Range | null; start: number; end: number }): Range {
  if (o.focused) return o.current
  if (!o.kept) return { from: o.end, to: o.end }
  const clamp = (n: number) => Math.min(o.end, Math.max(o.start, n))
  return { from: clamp(o.kept.from), to: clamp(o.kept.to) }
}

/** 걸릴 범위의 서식이 조각마다 다르다 */
export const MIXED = 'mixed'
export type Mixed = typeof MIXED

export type FormatSummary = {
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  /** 글자 색(#rrggbb), 상자 기본색이면 null */
  color: string | null | Mixed
  /** 글자 크기 마크('0.8em'·'30px'), 상자 기본 크기면 null */
  fontSize: string | null | Mixed
  /** 범위에 있는 글자 크기 마크(겹치지 않게). −/+를 막을지 정하는 데 쓴다 */
  fontSizes: (string | null)[]
}

/**
 * 서식이 걸릴 범위(formatScope)의 서식 요약(#306). 굵게 등은 범위의 글 전부에 걸렸을 때만 켜짐,
 * 색·크기는 조각마다 다르면 MIXED. 빈 상자는 다음에 칠 글의 서식(저장 마크)을 읽는다.
 */
export function formatSummary(state: EditorState): FormatSummary {
  const scope = formatScope(state)
  const pieces: Mark[][] = []
  if (scope) {
    state.doc.nodesBetween(scope.from, scope.to, (node) => {
      if (node.isText) pieces.push([...node.marks])
    })
  }
  if (!pieces.length) pieces.push([...(state.storedMarks ?? state.selection.$from.marks())])
  const has = (name: string) => pieces.every((marks) => marks.some((m) => m.type.name === name))
  const styles = pieces.map((marks) => marks.find((m) => m.type.name === 'textStyle')?.attrs ?? {})
  const one = (key: 'color' | 'fontSize') => {
    const values = [...new Set(styles.map((a) => (a[key] as string | null | undefined) || null))]
    return { value: values.length === 1 ? values[0] : MIXED, values }
  }
  const color = one('color')
  const fontSize = one('fontSize')
  return {
    bold: has('bold'),
    italic: has('italic'),
    underline: has('underline'),
    strike: has('strike'),
    color: color.value,
    fontSize: fontSize.value,
    fontSizes: fontSize.values,
  }
}

/**
 * 범위 글의 크기를 조각마다 저마다 delta px만큼 바꾼다(#306: 섞인 크기를 한 값으로 덮지 않는다).
 * 크기는 [min, max] 안으로 자르고, 색 등 다른 글자 모양은 그대로 둔다. 바뀐 것이 있으면 true.
 */
export function stepFontSizes(tr: Transaction, scope: { from: number; to: number }, base: number, delta: number, limits: { min: number; max: number }): boolean {
  const type = tr.doc.type.schema.marks.textStyle
  if (!type) return false
  const changes: { from: number; to: number; mark: Mark }[] = []
  tr.doc.nodesBetween(scope.from, scope.to, (node, pos) => {
    if (!node.isText) return
    const now = type.isInSet(node.marks)
    const px = Math.min(limits.max, Math.max(limits.min, resolveFontSize(base, now?.attrs.fontSize as string | null | undefined) + delta))
    const mark = type.create({ ...now?.attrs, fontSize: `${px}px` })
    if (now?.eq(mark)) return
    changes.push({ from: Math.max(pos, scope.from), to: Math.min(pos + node.nodeSize, scope.to), mark })
  })
  for (const c of changes) tr.addMark(c.from, c.to, c.mark)
  return changes.length > 0
}
