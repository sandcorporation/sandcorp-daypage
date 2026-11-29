import { Editor } from '@tiptap/core'
import * as Y from 'yjs'
import { addStroke, addTextBox, createPageDoc, readStrokes, readTextBoxes, textBoxContent, textBoxText, updateTextBox } from './doc'
import { textBoxExtensions } from './editorExtensions'
import { createUndoManager } from './undo'
import { isTextBoxHistoryKey } from './useUndo'

// #309 도구 막대 되돌리기 전이표: 동작 차례 × 되돌리기/다시하기 → 남는 상태.
// 글 상자 내용·서식(편집기가 쓰는 변경)도 페이지 되돌리기 하나의 이력에 쌓인다.

const ID = 'box1'
const mine = { me: true }

function fragmentBold(fragment: Y.XmlFragment | undefined): boolean {
  if (!fragment) return false
  const walk = (n: Y.XmlElement | Y.XmlText | Y.XmlHook): boolean => {
    if (n instanceof Y.XmlText) return (n.toDelta() as { attributes?: { bold?: unknown } }[]).some((op) => !!op.attributes?.bold)
    if (n instanceof Y.XmlElement) return n.toArray().some((c) => walk(c as Y.XmlElement))
    return false
  }
  return fragment.toArray().some(walk)
}

type World = ReturnType<typeof world>

function world({ quick = false } = {}) {
  const doc = createPageDoc('2026-11-29')
  const um = createUndoManager(doc, mine)
  // 남: 같은 장을 연 다른 연결(업데이트를 주고받는다)
  const other = new Y.Doc()
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc), 'remote')
  doc.on('update', (u: Uint8Array, origin: unknown) => {
    if (origin !== 'remote') Y.applyUpdate(other, u, 'remote')
  })
  other.on('update', (u: Uint8Array, origin: unknown) => {
    if (origin !== 'remote') Y.applyUpdate(doc, u, 'remote')
  })
  const editors: Editor[] = []
  const editorOn = (d: Y.Doc) => {
    const e = new Editor({ element: document.createElement('div'), extensions: textBoxExtensions(textBoxContent(d, ID)) })
    editors.push(e)
    return e
  }
  let mineEditor: Editor | null = null
  let theirEditor: Editor | null = null
  // quick: 300ms 안에 이어 한 것처럼 사이에 단계를 끊지 않는다
  const step = (f: () => void) => {
    f()
    if (!quick) um.stopCapturing()
  }
  return {
    doc,
    um,
    create: () => step(() => addTextBox(doc, { id: ID, x: 10, y: 10, width: 200, color: '#000', fontSize: 28, author: 'me' }, mine)),
    type: (t: string) =>
      step(() => {
        mineEditor ??= editorOn(doc)
        mineEditor.commands.focus('end')
        mineEditor.commands.insertContent(t)
      }),
    bold: () => step(() => mineEditor!.chain().selectAll().toggleBold().run()),
    move: () => step(() => updateTextBox(doc, ID, { x: 99 }, mine)),
    stroke: () =>
      step(() =>
        addStroke(doc, { id: 's1', tool: 'pen', color: '#000', width: 4, points: [0, 0, 0.5, 9, 9, 0.5], author: 'me', createdAt: 1 }, mine),
      ),
    theirType: (t: string) => {
      theirEditor ??= editorOn(other)
      theirEditor.commands.focus('end')
      theirEditor.commands.insertContent(t)
    },
    state: () => ({
      box: readTextBoxes(doc).length === 1,
      text: textBoxText(doc, ID),
      bold: fragmentBold(textBoxContent(doc, ID)),
      x: (readTextBoxes(doc)[0]?.x as number | undefined) ?? null,
      strokes: readStrokes(doc).length,
    }),
    destroy: () => editors.forEach((e) => e.destroy()),
  }
}

type Act = (w: World) => void
const create: Act = (w) => w.create()
const typeGa: Act = (w) => w.type('가')
const bold: Act = (w) => w.bold()
const move: Act = (w) => w.move()
const stroke: Act = (w) => w.stroke()
const theirNa: Act = (w) => w.theirType('나')

type S = ReturnType<World['state']>
const st = (s: Partial<S>): S => ({ box: true, text: '가', bold: false, x: 10, strokes: 0, ...s })

test.each<{ name: string; acts: Act[]; ops: ('undo' | 'redo')[]; want: S }>([
  { name: '만들기·쓰기 → 되돌리기 1: 상자는 남고 글만 빠짐', acts: [create, typeGa], ops: ['undo'], want: st({ text: '' }) },
  { name: '만들기·쓰기 → 되돌리기 2: 상자도 빠짐', acts: [create, typeGa], ops: ['undo', 'undo'], want: st({ box: false, text: '', x: null }) },
  { name: '만들기·쓰기 → 되돌리기 2·다시하기 2: 글까지 돌아옴', acts: [create, typeGa], ops: ['undo', 'undo', 'redo', 'redo'], want: st({}) },
  { name: '만들기·쓰기·굵게 → 되돌리기 1: 굵게만 풀림', acts: [create, typeGa, bold], ops: ['undo'], want: st({}) },
  { name: '만들기·쓰기·굵게 → 되돌리기·다시하기: 다시 굵게', acts: [create, typeGa, bold], ops: ['undo', 'redo'], want: st({ bold: true }) },
  { name: '만들기·쓰기·옮기기 → 되돌리기 1: 자리만', acts: [create, typeGa, move], ops: ['undo'], want: st({}) },
  { name: '만들기·쓰기·옮기기 → 되돌리기 2: 글도', acts: [create, typeGa, move], ops: ['undo', 'undo'], want: st({ text: '' }) },
  { name: '쓰기·획·굵게 → 되돌리기 1: 굵게만', acts: [create, typeGa, stroke, bold], ops: ['undo'], want: st({ strokes: 1 }) },
  { name: '쓰기·획·굵게 → 되돌리기 2: 획도', acts: [create, typeGa, stroke, bold], ops: ['undo', 'undo'], want: st({}) },
  { name: '쓰기·굵게·획 → 되돌리기 2: 획 다음 굵게', acts: [create, typeGa, bold, stroke], ops: ['undo', 'undo'], want: st({}) },
  {
    name: '남이 덧붙인 뒤 내 굵게 → 되돌리기 1: 굵게만, 남의 글은 남음',
    acts: [create, typeGa, theirNa, bold],
    ops: ['undo'],
    want: st({ text: '가나' }),
  },
  {
    name: '남이 덧붙인 뒤 → 되돌리기 2: 내 글만 빠지고 남의 글은 남음',
    acts: [create, typeGa, theirNa, bold],
    ops: ['undo', 'undo'],
    want: st({ text: '나' }),
  },
  {
    name: '남만 쓴 글은 되돌리지 않는다(내 만들기 다음 남의 글 → 되돌리기 1은 내 만들기)',
    acts: [create, move, theirNa],
    ops: ['undo'],
    want: st({ text: '나' }),
  },
])('$name', ({ acts, ops, want }) => {
  const w = world()
  acts.forEach((a) => a(w))
  ops.forEach((op) => w.um[op]())
  expect(w.state()).toEqual(want)
  w.destroy()
})

test.each<{ name: string; ops: ('undo' | 'redo')[]; want: S }>([
  { name: '되돌리기 1: 굵게만', ops: ['undo'], want: st({}) },
  { name: '되돌리기 2: 글', ops: ['undo', 'undo'], want: st({ text: '' }) },
  { name: '되돌리기 3: 상자', ops: ['undo', 'undo', 'undo'], want: st({ box: false, text: '', x: null }) },
  { name: '되돌리기 1·다시하기 1', ops: ['undo', 'redo'], want: st({ bold: true }) },
])('300ms 안에 이어 한 만들기·쓰기·굵게도 따로: $name', ({ ops, want }) => {
  const w = world({ quick: true })
  w.create()
  w.type('가')
  w.bold()
  ops.forEach((op) => w.um[op]())
  expect(w.state()).toEqual(want)
  w.destroy()
})

test('300ms 안에 이어 쓴 글자는 한 단계(굵게 뒤 쓴 글도 굵게와 따로)', () => {
  const w = world({ quick: true })
  w.create()
  w.type('가')
  w.type('나')
  w.bold()
  w.type('다')
  w.um.undo()
  expect(w.state()).toEqual(st({ text: '가나', bold: true }))
  w.um.undo()
  expect(w.state()).toEqual(st({ text: '가나' }))
  w.um.undo()
  expect(w.state()).toEqual(st({ text: '' }))
  w.destroy()
})

test('편집기에서 쓴 뒤 되돌릴 것이 생긴다(키보드로 서식만 바꿔도)', () => {
  const w = world()
  w.create()
  w.type('가')
  w.um.clear()
  expect(w.um.canUndo()).toBe(false)
  w.bold()
  expect(w.um.canUndo()).toBe(true)
  w.destroy()
})

test('편집기 안 Ctrl+Z는 편집기 따로의 이력을 쓰지 않는다(페이지 되돌리기가 받는다)', () => {
  const w = world()
  w.create()
  w.type('가')
  const editor = new Editor({ element: document.createElement('div'), extensions: textBoxExtensions(textBoxContent(w.doc, ID)) })
  editor.commands.focus('end')
  editor.commands.insertContent('다')
  const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })
  editor.view.dom.dispatchEvent(event)
  expect(textBoxText(w.doc, ID)).toBe('가다')
  editor.destroy()
  w.destroy()
})

test.each([
  { name: '글 상자 안 Mod+Z → 페이지가 받음', inBox: true, combo: 'Mod+Z', want: true },
  { name: '글 상자 안 Mod+Shift+Z → 페이지가 받음', inBox: true, combo: 'Mod+Shift+Z', want: true },
  { name: '글 상자 안 Mod+Y → 페이지가 받음', inBox: true, combo: 'Mod+Y', want: true },
  { name: '글 상자 안 Mod+B(굵게) → 편집기 몫', inBox: true, combo: 'Mod+B', want: false },
  { name: '글 상자 안 Z(글자) → 편집기 몫', inBox: true, combo: 'Z', want: false },
  { name: '이름 칸 Mod+Z → 입력 칸 몫', inBox: false, combo: 'Mod+Z', want: false },
])('편집기 키 넘기기: $name', ({ inBox, combo, want }) => {
  const el = document.createElement(inBox ? 'div' : 'input')
  if (inBox) {
    el.className = 'textbox-editor'
    el.contentEditable = 'true'
    // jsdom은 isContentEditable을 계산하지 않는다
    Object.defineProperty(el, 'isContentEditable', { value: true })
  }
  expect(isTextBoxHistoryKey(el, combo)).toBe(want)
})
