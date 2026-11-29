import { EditorState, Selection, TextSelection } from '@tiptap/pm/state'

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

/** 서식이 걸릴 범위를 고른 상태. 막대의 눌림 표시를 그 범위의 실제 서식으로 읽는 데 쓴다. */
export function scopedState(state: EditorState): EditorState {
  const scope = formatScope(state)
  if (!scope || !state.selection.empty) return state
  return EditorState.create({ doc: state.doc, selection: TextSelection.create(state.doc, scope.from, scope.to) })
}
