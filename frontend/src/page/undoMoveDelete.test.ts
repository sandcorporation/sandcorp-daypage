import { Editor } from '@tiptap/core'
import { addTextBox, createPageDoc, deleteSelection, readTextBoxes, textBoxContent, updateTextBox } from './doc'
import { textBoxExtensions } from './editorExtensions'
import { createUndoManager } from './undo'

// #467 글 상자를 옮기고 바로(300ms 안에, 고정 대기 없이) 「고른 것 지우기」를 눌러도 이동과 삭제는 따로 되돌릴 단계다.
// 되돌리기 한 번에 지우기 직전 자리(B)·본문·서식, 두 번째에 이동 전 자리(A).

const ID = 'box1'
const mine = { me: true }
const A = { x: 10, y: 10 }
const B = { x: 120, y: 64 }

function setup() {
  const doc = createPageDoc('2026-12-03')
  const um = createUndoManager(doc, mine)
  addTextBox(doc, { id: ID, ...A, width: 200, color: '#000', fontSize: 28, author: 'me' }, mine)
  um.stopCapturing()
  const editor = new Editor({ element: document.createElement('div'), extensions: textBoxExtensions(textBoxContent(doc, ID)) })
  editor.chain().focus('end').insertContent('가나').run()
  um.stopCapturing()
  editor.chain().selectAll().setFontSize('40px').run()
  um.stopCapturing()
  const formatted = editor.getHTML()
  editor.destroy()
  const look = () => {
    const e = new Editor({ element: document.createElement('div'), extensions: textBoxExtensions(textBoxContent(doc, ID)) })
    const html = e.getHTML()
    e.destroy()
    return html
  }
  const pos = () => {
    const [b] = readTextBoxes(doc)
    return b && { x: b.x, y: b.y }
  }
  return { doc, um, formatted, look, pos }
}

test('이동 직후 선택 삭제: 되돌리기 한 번에 B 위치·본문·서식, 두 번째에 A', () => {
  const { doc, um, formatted, look, pos } = setup()
  const base = um.undoStack.length

  updateTextBox(doc, ID, B, mine)
  deleteSelection(doc, [], [ID], mine)
  expect(readTextBoxes(doc)).toHaveLength(0)
  // 이동과 삭제가 각각 한 단계다
  expect(um.undoStack.length).toBe(base + 2)

  um.undo()
  expect(pos()).toEqual(B)
  expect(look()).toBe(formatted)

  um.undo()
  expect(pos()).toEqual(A)
  expect(look()).toBe(formatted)
})

test('선택 삭제 뒤 곧바로 이어 하는 작업도 지우기와 합쳐지지 않는다', () => {
  const { doc, um } = setup()
  addTextBox(doc, { id: 'box2', x: 0, y: 300, width: 200, color: '#000', fontSize: 28, author: 'me' }, mine)
  um.stopCapturing()
  const base = um.undoStack.length

  deleteSelection(doc, [], [ID], mine)
  updateTextBox(doc, 'box2', { x: 50 }, mine)
  expect(um.undoStack.length).toBe(base + 2)
  um.undo()
  expect(readTextBoxes(doc).map((b) => b.id)).toEqual(['box2'])
  um.undo()
  expect(readTextBoxes(doc).map((b) => b.id).sort()).toEqual(['box1', 'box2'])
})
