import { Editor } from '@tiptap/core'
import { textBoxExtensions } from './editorExtensions'
import { TextSelection } from '@tiptap/pm/state'
import * as Y from 'yjs'
import { addTextBox, createPageDoc, textBoxContent } from './doc'
import { applyInScope, editingAfterBarClose, editingAfterPress, focusAfterFormat, formatScope, formatSummary, keptAfterFocus, keptRange, MIXED, selectionBeforeKey, selectionOnOpen, stepFontSizes, type BarClose, type FocusTo, type Kept, type PressOn } from './formatScope'
import { createUndoManager } from './undo'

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

// #318 서식이 걸릴 범위는 막대를 연 순간의 선택으로 정한다. <p>hello world</p>: 글은 1..12, 「world」는 7..12
type Opened = { focused: boolean; moves: FocusTo[] }
const OPENED: { name: string; how: Opened }[] = [
  { name: '마우스로 연 막대(초점이 편집기에 남음)', how: { focused: true, moves: [] } },
  { name: '키보드: Shift+Tab으로 손잡이 → Enter', how: { focused: false, moves: ['grip'] } },
  { name: '키보드: 막대에서 Tab으로 손잡이 → Enter', how: { focused: false, moves: ['editing', 'grip'] } },
  { name: '손잡이에서 Tab으로 다른 곳에 갔다가 손잡이로', how: { focused: false, moves: ['grip', 'elsewhere'] } },
  { name: '다른 곳을 눌렀다가 손잡이로', how: { focused: false, moves: ['elsewhere'] } },
]
const SELECTIONS = [
  { name: '접힌 커서', sel: [4, 4] as const },
  { name: '고른 「world」', sel: [7, 12] as const },
]
const WHOLE = { from: 1, to: 12 }
const ORANGE = '#c2410c'
const ORANGE_CSS = 'rgb(194, 65, 12)'
test.each(OPENED.flatMap((o) => SELECTIONS.map((s) => ({ ...o, selName: s.name, sel: s.sel }))))('$name × $selName', ({ how, sel }) => {
  const editor = new Editor({ extensions: textBoxExtensions(), content: '<p>hello world</p>' })
  editor.commands.setTextSelection({ from: sel[0], to: sel[1] })
  // 손잡이에서 떠나면(다른 곳) 남긴 선택을 버린다: 그 뒤 초점 이동은 손잡이 → 다른 곳
  let kept: Kept | null = null
  for (const to of how.moves) kept = to === 'elsewhere' && kept ? null : keptAfterFocus(to, editor.state)
  const at = selectionOnOpen({ focused: how.focused, current: editor.state.selection, kept: keptRange(editor.state, kept), start: 1, end: 12 })
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at.from, at.to)))

  const keepsRange = sel[0] !== sel[1] && (how.focused || how.moves.at(-1) === 'grip')
  expect(formatScope(editor.state)).toEqual(keepsRange ? { from: 7, to: 12 } : WHOLE)
  // 색을 고르면 걸릴 범위에만 칠하고, 막대를 닫아도 고른 범위가 편집기에 남는다
  applyInScope(editor, (c) => c.setColor(ORANGE))
  const colored = editor.getHTML()
  expect(colored).toBe(keepsRange ? `<p>hello <span style="color: ${ORANGE_CSS};">world</span></p>` : `<p><span style="color: ${ORANGE_CSS};">hello world</span></p>`)
  expect({ from: editor.state.selection.from, to: editor.state.selection.to }).toEqual(keepsRange ? { from: 7, to: 12 } : { from: at.from, to: at.from })
})

test('#318 남긴 선택이 글보다 길면(그사이 글이 줄었으면) 글 끝에서 자른다', () => {
  expect(selectionOnOpen({ focused: false, current: { from: 1, to: 1 }, kept: { from: 7, to: 30 }, start: 1, end: 9 })).toEqual({ from: 7, to: 9 })
})

// #325 누른 것의 종류 → 그 상자 편집을 이어 가나(keep)/마치나(leave). 마우스·터치·키보드마다.
const PRESS: [PressOn, { mouse: 'keep' | 'leave'; touch: 'keep' | 'leave'; keyboard: 'keep' | 'leave' }][] = [
  ['editor', { mouse: 'keep', touch: 'keep', keyboard: 'keep' }],
  ['format-bar', { mouse: 'keep', touch: 'keep', keyboard: 'keep' }],
  // 이 상자의 손잡이(⠿·폭): 마우스·터치로 누르면 초점을 편집기에 둔 채 끌거나 막대를 연다
  ['grip', { mouse: 'keep', touch: 'keep', keyboard: 'leave' }],
  // 다른 상자의 손잡이(⠿·폭, #343): 누르면 초점을 옮기지 않아도 이 상자 편집을 마친다(친 글이 이 상자로 들어가지 않는다)
  ['other-grip', { mouse: 'leave', touch: 'leave', keyboard: 'leave' }],
  // 보기 칸 단추(돌리기·확대)·잉크 색·굵기: 누르면 단추 동작만 하고 계속 쓴다. Tab으로 나가면 마친다(초점을 가두지 않는다)
  ['view-button', { mouse: 'keep', touch: 'keep', keyboard: 'leave' }],
  ['tool', { mouse: 'leave', touch: 'leave', keyboard: 'leave' }],
  ['other-box', { mouse: 'leave', touch: 'leave', keyboard: 'leave' }],
  ['paper', { mouse: 'leave', touch: 'leave', keyboard: 'leave' }],
]
test.each(PRESS.flatMap(([on, row]) => (['mouse', 'touch', 'keyboard'] as const).map((via) => ({ on, via, want: row[via] }))))(
  '#325 $on × $via → $want',
  ({ on, via, want }) => {
    expect(editingAfterPress(on, via)).toBe(want)
  },
)

// 불변식: 편집 중 모양 ⇔ 키가 편집기(또는 그 막대)로 감. keep이면 초점이 편집기·막대에 남고, leave면 편집 중 모양을 지운다.
test('#325 불변식: keep ⇔ 키가 편집기·막대로 간다(초점이 편집기·막대·마우스로 누른 단추에 머문다)', () => {
  for (const [on] of PRESS) {
    for (const via of ['mouse', 'touch', 'keyboard'] as const) {
      const keysToEditor = on === 'editor' || on === 'format-bar' || (via !== 'keyboard' && (on === 'grip' || on === 'view-button'))
      expect(editingAfterPress(on, via) === 'keep').toBe(keysToEditor)
    }
  }
})

// #336 서식 막대가 닫힌 까닭 → 그 상자 편집을 이어 가나(keep: 초점을 편집기로)/마치나(leave: 편집 중 모양을 지운다).
// 막대가 통째로 내려가면 focusout이 오지 않으므로(도구 바꿈·상자 지움·장 교체) 닫는 쪽이 이 결과를 적용한다.
const BAR_CLOSE: [BarClose, { mouse: 'keep' | 'leave'; touch: 'keep' | 'leave'; keyboard: 'keep' | 'leave' }][] = [
  ['escape', { mouse: 'keep', touch: 'keep', keyboard: 'keep' }],
  // 손잡이를 다시 눌러 닫기: 마우스·터치는 초점을 편집기에 두고, 키보드로 손잡이에 왔으면 이미 편집을 마쳤다
  ['grip', { mouse: 'keep', touch: 'keep', keyboard: 'leave' }],
  ['tool', { mouse: 'leave', touch: 'leave', keyboard: 'leave' }],
  ['outside', { mouse: 'leave', touch: 'leave', keyboard: 'leave' }],
  ['box-removed', { mouse: 'leave', touch: 'leave', keyboard: 'leave' }],
  ['page-replaced', { mouse: 'leave', touch: 'leave', keyboard: 'leave' }],
]

test.each(BAR_CLOSE.flatMap(([why, row]) => (['mouse', 'touch', 'keyboard'] as const).map((via) => ({ why, via, want: row[via] }))))(
  '#336 막대 닫힘 $why × $via → $want',
  ({ why, via, want }) => {
    expect(editingAfterBarClose(why, via)).toBe(want)
  },
)

test.each([
  { openedBy: 'pointer' as const, focus: 'editor' },
  { openedBy: 'keyboard' as const, focus: 'button' },
])('#324 $openedBy로 연 막대에서 서식 단추를 누른 뒤 초점: $focus', ({ openedBy, focus }) => {
  expect(focusAfterFormat(openedBy)).toBe(focus)
})

test('#324 키보드로 연 막대의 서식 단추는 초점을 단추에 두고 고른 범위에만 서식을 건다', () => {
  const host = document.createElement('div')
  const button = document.createElement('button')
  document.body.append(host, button)
  const editor = new Editor({ element: host, extensions: textBoxExtensions(), content: '<p>hello world</p>' })
  editor.commands.setTextSelection({ from: 7, to: 12 })
  button.focus()
  applyInScope(editor, (c) => c.toggleBold(), 'keyboard')
  applyInScope(editor, (c) => c.setColor(ORANGE), 'keyboard')
  expect(document.activeElement).toBe(button)
  expect(editor.getHTML()).toBe(`<p>hello <span style="color: ${ORANGE_CSS};"><strong>world</strong></span></p>`)
  editor.destroy()
  host.remove()
  button.remove()
})

// #322 남긴 선택은 손잡이에 있는 동안 글이 바뀌어도 같은 글자를 가리킨다. 내 편집기는 「hello world」, 「world」(7..12)를 골라 손잡이로 간다.
// 남: 같은 장을 연 다른 연결의 편집기. 되돌리기: 고르기 전에 앞에 친 「zz」를 손잡이에서 되돌린다.
const me = { me: true }
function shared() {
  const doc = createPageDoc('2026-11-29')
  addTextBox(doc, { id: 'b', x: 10, y: 10, width: 200, color: '#000', fontSize: 28, author: 'me' }, me)
  const um = createUndoManager(doc, me)
  const other = new Y.Doc()
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc), 'remote')
  doc.on('update', (u: Uint8Array, origin: unknown) => origin !== 'remote' && Y.applyUpdate(other, u, 'remote'))
  other.on('update', (u: Uint8Array, origin: unknown) => origin !== 'remote' && Y.applyUpdate(doc, u, 'remote'))
  const editorOn = (d: Y.Doc) => new Editor({ element: document.createElement('div'), extensions: textBoxExtensions(textBoxContent(d, 'b')) })
  const mine = editorOn(doc)
  mine.commands.insertContentAt(1, 'hello world')
  um.stopCapturing()
  return { um, mine, theirs: editorOn(other) }
}
type Shared = ReturnType<typeof shared>
const KEPT_CHANGES: { name: string; before?: (s: Shared) => void; change: (s: Shared) => void; want: string | null }[] = [
  { name: '남이 앞에 삽입', change: (s) => s.theirs.commands.insertContentAt(1, 'ab'), want: 'world' },
  { name: '남이 범위 바로 앞에 삽입', change: (s) => s.theirs.commands.insertContentAt(7, 'X'), want: 'world' },
  { name: '남이 뒤에 삽입', change: (s) => s.theirs.commands.insertContentAt(12, '!!'), want: 'world' },
  { name: '남이 범위 안 삭제', change: (s) => s.theirs.commands.deleteRange({ from: 8, to: 10 }), want: 'wld' },
  { name: '남이 앞 글을 지움', change: (s) => s.theirs.commands.deleteRange({ from: 1, to: 4 }), want: 'world' },
  { name: '남이 범위 글을 전부 삭제', change: (s) => s.theirs.commands.deleteRange({ from: 7, to: 12 }), want: null },
  {
    name: '앞에 친 글을 되돌림',
    before: (s) => {
      s.mine.commands.insertContentAt(1, 'zz')
      s.um.stopCapturing()
    },
    change: (s) => s.um.undo(),
    want: 'world',
  },
]
test.each(KEPT_CHANGES)('#322 남긴 뒤 $name → 같은 글자', ({ before, change, want }) => {
  const s = shared()
  before?.(s)
  const start = s.mine.state.doc.textContent.indexOf('world') + 1
  s.mine.commands.setTextSelection({ from: start, to: start + 5 })
  const kept = keptAfterFocus('grip', s.mine.state)
  change(s)
  const range = keptRange(s.mine.state, kept)
  expect(range).not.toBeNull()
  const { from, to } = range!
  // 지워졌으면 접힌 커서(→ 상자 글 전체 규칙)
  expect(want === null ? from === to : s.mine.state.doc.textBetween(from, to)).toBe(want === null ? true : want)
  if (want === null) return
  // 색을 고르면 그 글자에만 칠한다
  s.mine.view.dispatch(s.mine.state.tr.setSelection(TextSelection.create(s.mine.state.doc, from, to)))
  applyInScope(s.mine, (c) => c.setColor(ORANGE))
  expect(s.mine.getHTML()).toContain(`<span style="color: ${ORANGE_CSS};">${want}</span>`)
})

// #358 키를 받기 전에 쓸 선택: 편집기 선택 × 화면 선택 × 조합 중
test.each([
  { name: '화면 선택이 늦게 읽혔다(접힌 커서 → 고른 두 글자) → 화면 선택', editor: { anchor: 6, head: 6 }, dom: { anchor: 6, head: 4 }, composing: false, want: { anchor: 6, head: 4 } },
  { name: '첫 Shift+화살표만 읽혔다(한 글자 → 두 글자) → 화면 선택', editor: { anchor: 6, head: 5 }, dom: { anchor: 6, head: 4 }, composing: false, want: { anchor: 6, head: 4 } },
  { name: '가운데를 오른쪽으로 고름 → 방향 그대로', editor: { anchor: 2, head: 2 }, dom: { anchor: 2, head: 4 }, composing: false, want: { anchor: 2, head: 4 } },
  { name: '같다 → 그대로', editor: { anchor: 6, head: 4 }, dom: { anchor: 6, head: 4 }, composing: false, want: null },
  { name: '화면 선택이 편집기 밖 → 그대로', editor: { anchor: 6, head: 4 }, dom: null, composing: false, want: null },
  { name: '한글 조합 중 → 그대로', editor: { anchor: 6, head: 6 }, dom: { anchor: 7, head: 7 }, composing: true, want: null },
])('selectionBeforeKey: $name', ({ editor, dom, composing, want }) => {
  expect(selectionBeforeKey({ editor, dom, composing })).toEqual(want)
})
