import { Editor } from '@tiptap/core'
import { textBoxExtensions } from './editorExtensions'
import { formatScope, formatSummary, MIXED, stepFontSizes } from './formatScope'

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
  expect(formatSummary(editor.state).bold).toBe(false)
})

// #306 걸릴 범위(접힌 커서면 상자 글 전체)의 서식 요약: 조각마다 다르면 섞임, 굵게 등은 전부 걸렸을 때만 켜짐
const NONE = { bold: false, italic: false, underline: false, strike: false, color: null, fontSize: null, fontSizes: [null] }
test.each([
  { name: '한 값', html: '<p><strong><span style="color: #2A47B0; font-size: 40px">hello</span></strong></p>', want: { ...NONE, bold: true, color: '#2A47B0', fontSize: '40px', fontSizes: ['40px'] } },
  { name: '섞인 크기', html: '<p><span style="font-size: 40px">he</span>llo</p>', want: { ...NONE, fontSize: MIXED, fontSizes: ['40px', null] } },
  { name: '섞인 색', html: '<p><span style="color: #2A47B0">he</span><span style="color: #C2410C">llo</span></p>', want: { ...NONE, color: MIXED } },
  { name: '섞인 굵게', html: '<p><strong>he</strong>llo</p><p><em>wor</em></p>', want: NONE },
  { name: '여러 줄 전부 기울임', html: '<p><em>he</em></p><p><em>llo</em></p>', want: { ...NONE, italic: true } },
  { name: '빈 상자', html: '<p></p>', want: NONE },
])('서식 요약: $name', ({ html, want }) => {
  const editor = new Editor({ extensions: textBoxExtensions(), content: html })
  editor.commands.focus('end')
  expect(formatSummary(editor.state)).toEqual(want)
})

test('서식 요약: 고른 범위만 본다', () => {
  expect(formatSummary(stateOf('<p><strong>he</strong>llo</p>', [1, 3]))).toMatchObject({ bold: true })
})

test('서식 요약: 빈 상자는 다음에 칠 글의 서식(저장 마크)', () => {
  const editor = new Editor({ extensions: textBoxExtensions(), content: '<p></p>' })
  editor.commands.focus('end')
  editor.chain().toggleMark('bold').setFontSize('30px').run()
  expect(formatSummary(editor.state)).toMatchObject({ bold: true, fontSize: '30px' })
})

// −/+: 조각마다 저마다 2px씩, 범위 끝에서 자르고, 색은 그대로
const step = (html: string, delta: number, sel: 'end' | [number, number] = 'end') => {
  const editor = new Editor({ extensions: textBoxExtensions(), content: html })
  if (sel === 'end') editor.commands.focus('end')
  else editor.commands.setTextSelection({ from: sel[0], to: sel[1] })
  const scope = formatScope(editor.state)!
  const changed = editor.chain().command(({ tr }) => stepFontSizes(tr, scope, 28, delta, { min: 10, max: 72 })).run()
  return { html: editor.getHTML(), changed }
}
test.each([
  { name: '섞인 크기는 조각마다 +2', html: '<p><span style="font-size: 40px">he</span>llo</p>', delta: 2, want: '<p><span style="font-size: 42px;">he</span><span style="font-size: 30px;">llo</span></p>' },
  { name: '섞인 크기는 조각마다 −2', html: '<p><span style="font-size: 40px">he</span>llo</p>', delta: -2, want: '<p><span style="font-size: 38px;">he</span><span style="font-size: 26px;">llo</span></p>' },
  { name: '색은 그대로 둔다', html: '<p><span style="color: #2A47B0; font-size: 40px">he</span>llo</p>', delta: 2, want: '<p><span style="color: rgb(42, 71, 176); font-size: 42px;">he</span><span style="font-size: 30px;">llo</span></p>' },
  { name: '끝에 닿은 조각은 자른다', html: '<p><span style="font-size: 71px">he</span><span style="font-size: 72px">llo</span></p>', delta: 2, want: '<p><span style="font-size: 72px;">hello</span></p>' },
])('−/+: $name', ({ html, delta, want }) => {
  expect(step(html, delta).html).toBe(want)
})

test('−/+: 모든 조각이 끝이면 바꾸지 않는다', () => {
  expect(step('<p><span style="font-size: 72px">hello</span></p>', 2).changed).toBe(false)
})

test('−/+: 고른 범위만 바꾼다', () => {
  expect(step('<p>hello</p>', 2, [1, 3]).html).toBe('<p><span style="font-size: 30px;">he</span>llo</p>')
})
