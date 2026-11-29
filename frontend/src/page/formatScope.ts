import type { Mark } from '@tiptap/pm/model'
import { Selection, type EditorState, type Transaction } from '@tiptap/pm/state'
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
