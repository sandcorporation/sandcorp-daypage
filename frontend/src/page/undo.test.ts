import { Editor } from '@tiptap/core'
import * as Y from 'yjs'
import { addStroke, addTextBox, createPageDoc, readStrokes, readTextBoxes, textBoxContent, textBoxText, updateTextBox } from './doc'
import { textBoxExtensions } from './editorExtensions'
import { createUndoManager } from './undo'
import { DEFAULT_KEYMAP, historyKey, keyRoute, type KeyTarget, keymapFrom, resetKeymapStore, saveKeymap, type HistoryAction } from './shortcuts'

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

// #316 「글 상자 안·밖 키 → 동작」: 단축키표(기본·바꿈·끔·다른 동작에 줌) × 키 조합. null은 되돌리기가 아님(글 상자에서는 글로 넘김).
const KEYMAPS = {
  기본: DEFAULT_KEYMAP,
  바꿈: keymapFrom({ undo: ['Alt+Z'], redo: ['F2'] }),
  끔: keymapFrom({ undo: [], redo: [] }),
  '다른 동작': keymapFrom({ pen: ['Mod+Z'], eraser: ['Mod+Y'], select: ['Mod+Shift+Z'] }),
  뒤바꿈: keymapFrom({ undo: ['Mod+Y'], redo: ['Mod+Z'] }),
  '글자 키': keymapFrom({ undo: ['Z'], redo: ['Shift+Z'] }),
  '편집기 키': keymapFrom({ undo: ['Mod+B'] }),
}
const COMBOS = ['Mod+Z', 'Mod+Y', 'Mod+Shift+Z', 'Alt+Z', 'F2', 'Z', 'Shift+Z', 'Mod+B']
const U = 'undo'
const R = 'redo'
const _ = null

test.each<[keyof typeof KEYMAPS, boolean, (HistoryAction | null)[]]>([
  //                    Mod+Z Mod+Y Mod+Shift+Z Alt+Z F2 Z Shift+Z Mod+B
  ['기본', true, [U, R, R, _, _, _, _, _]],
  ['기본', false, [U, R, R, _, _, _, _, _]],
  ['바꿈', true, [U, R, R, U, R, _, _, _]],
  ['바꿈', false, [_, _, _, U, R, _, _, _]],
  ['끔', true, [U, R, R, _, _, _, _, _]],
  ['끔', false, [_, _, _, _, _, _, _, _]],
  ['다른 동작', true, [U, R, R, _, _, _, _, _]],
  ['다른 동작', false, [_, _, _, _, _, _, _, _]],
  ['뒤바꿈', true, [R, U, R, _, _, _, _, _]],
  ['뒤바꿈', false, [R, U, _, _, _, _, _, _]],
  ['글자 키', true, [U, R, R, _, _, _, _, _]],
  ['글자 키', false, [_, _, _, _, _, U, R, _]],
  ['편집기 키', true, [U, R, R, _, _, _, _, U]],
  ['편집기 키', false, [_, R, R, _, _, _, _, U]],
])('되돌리기 키: %s 표, 글 상자 안=%s', (name, inTextBox, want) => {
  expect(COMBOS.map((combo) => historyKey(KEYMAPS[name], combo, inTextBox))).toEqual(want)
})

// #336·#338 키 조합 × 대상 × 표 → 창이 할 동작. block은 기본 동작(브라우저 되돌리기)만 막고 아무것도 하지 않는다, null은 그대로 둔다.
// 서식 막대는 「글 상자 편집 중」의 일부라 글 상자 안과 같다: 글자 단축키(도구·보기)는 돌지 않고 되돌리기·다시하기만 받는다.
// 그 밖에서는 표를 보고, 표준 되돌리기 키(Mod+Z·Mod+Y·Mod+Shift+Z)가 표에 없으면 막기만 한다. 입력칸(제목 등)은 입력칸 몫이다.
const B = 'block'
const ROUTE_COMBOS = ['E', 'R', 'F', 'Mod+Z', 'Mod+Y', 'Mod+Shift+Z', 'Alt+Z']
test.each<[keyof typeof KEYMAPS, KeyTarget, (string | null)[]]>([
  //                          E         R           F        Mod+Z Mod+Y Mod+Shift+Z Alt+Z
  ['기본', 'page', ['eraser', 'rotateCw', 'focus', U, R, R, _]],
  ['기본', 'text-box', [_, _, _, U, R, R, _]],
  ['기본', 'format-bar', [_, _, _, U, R, R, _]],
  ['기본', 'input', [_, _, _, _, _, _, _]],
  ['바꿈', 'page', ['eraser', 'rotateCw', 'focus', B, B, B, U]],
  ['바꿈', 'text-box', [_, _, _, U, R, R, U]],
  ['바꿈', 'format-bar', [_, _, _, U, R, R, U]],
  ['바꿈', 'input', [_, _, _, _, _, _, _]],
  ['끔', 'page', ['eraser', 'rotateCw', 'focus', B, B, B, _]],
  ['끔', 'input', [_, _, _, _, _, _, _]],
  // 표준 키를 다른 동작에 줬으면 그 동작이 돈다(기본 되돌리기는 돌지 않는다)
  ['다른 동작', 'page', [_, 'rotateCw', 'focus', 'pen', 'eraser', 'select', _]],
  ['다른 동작', 'format-bar', [_, _, _, U, R, R, _]],
  ['뒤바꿈', 'page', ['eraser', 'rotateCw', 'focus', R, U, B, _]],
])('키 판정: %s 표, 대상 %s', (name, target, want) => {
  expect(ROUTE_COMBOS.map((combo) => keyRoute(KEYMAPS[name], combo, target))).toEqual(want)
})

test.each([
  { name: '바꾼 되돌리기 키는 삼킨다', init: { key: 'z', code: 'KeyZ', altKey: true }, swallowed: true },
  { name: '표를 바꿔도 표준 Ctrl+Z는 삼킨다', init: { key: 'z', code: 'KeyZ', ctrlKey: true }, swallowed: true },
  { name: '글자는 넘긴다', init: { key: 'z', code: 'KeyZ' }, swallowed: false },
  // 자판 배열이 달라 글자는 z여도 자리가 다르면 단축키가 아니다. 넘기되 편집기 따로의 이력이 받지 않는다
  { name: '자리가 다른 Ctrl+z는 넘긴다', init: { key: 'z', code: 'KeyW', ctrlKey: true }, swallowed: false },
])('편집기 키 삼키기: $name', ({ init, swallowed }) => {
  saveKeymap(KEYMAPS['바꿈'])
  resetKeymapStore()
  const w = world()
  w.create()
  w.type('가')
  const editor = new Editor({ element: document.createElement('div'), extensions: textBoxExtensions(textBoxContent(w.doc, ID)) })
  editor.commands.focus('end')
  editor.commands.insertContent('다')
  const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })
  editor.view.dom.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(swallowed)
  expect(textBoxText(w.doc, ID)).toBe('가다')
  editor.destroy()
  w.destroy()
  localStorage.clear()
  resetKeymapStore()
})
