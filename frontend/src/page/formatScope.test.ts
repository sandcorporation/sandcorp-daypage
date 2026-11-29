import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { textBoxExtensions } from './editorExtensions'
import { formatScope, scopedState } from './formatScope'

function stateOf(html: string, sel: 'end' | 'all' | [number, number]) {
  const editor = new Editor({ extensions: textBoxExtensions(), content: html })
  if (sel === 'end') editor.commands.focus('end')
  else if (sel === 'all') editor.commands.selectAll()
  else editor.commands.setTextSelection({ from: sel[0], to: sel[1] })
  return editor.state
}

// <p>hello</p>: 글은 1..6, 두 줄이면 둘째 줄 글은 8..13
test.each([
  { name: '⠿로 연 경우(글 끝 접힌 커서) → 상자 글 전체', html: '<p>hello</p>', sel: 'end' as const, want: { from: 1, to: 6 } },
  { name: '글 가운데 접힌 커서 → 상자 글 전체', html: '<p>hello</p>', sel: [3, 3] as [number, number], want: { from: 1, to: 6 } },
  { name: '여러 줄 접힌 커서 → 첫 줄 처음부터 끝 줄 끝까지', html: '<p>hello</p><p>world</p>', sel: [2, 2] as [number, number], want: { from: 1, to: 13 } },
  { name: '고른 범위 → 그 범위만', html: '<p>hello</p>', sel: [2, 4] as [number, number], want: { from: 2, to: 4 } },
  { name: '빈 상자 → 없음(다음에 칠 글)', html: '<p></p>', sel: 'end' as const, want: null },
])('$name', ({ html, sel, want }) => {
  expect(formatScope(stateOf(html, sel))).toEqual(want)
})

test('접힌 커서의 눌림 표시는 상자 글 전체의 서식을 읽는다(저장 마크가 아니라)', () => {
  const editor = new Editor({ extensions: textBoxExtensions(), content: '<p>hello</p>' })
  editor.commands.focus('end')
  editor.commands.toggleMark('bold') // 저장 마크만 굵게
  const s = scopedState(editor.state)
  expect(s.selection).toBeInstanceOf(TextSelection)
  expect([s.selection.from, s.selection.to]).toEqual([1, 6])
  expect(s.storedMarks).toBeNull()
})
