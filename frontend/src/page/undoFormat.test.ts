import { Editor } from '@tiptap/core'
import { addTextBox, createPageDoc, deleteTextBox, readTextBoxes, textBoxContent } from './doc'
import { textBoxExtensions } from './editorExtensions'
import { createUndoManager } from './undo'

// #465 글자 크기·색·굵게를 바꾼 글 상자를 지웠다가 되돌리면 그 서식 그대로 돌아온다. 서식 바꾸기는 지우기와 합쳐지지 않는 따로의 되돌리기 단계다.
// 근본 원인을 undoStack 길이로 가렸다: 서식 단계는 하나 쌓이고(길이 +1) 지우기는 그 위에 따로 쌓인다(+1) — 합쳐지거나 안 쌓이지 않는다.

const ID = 'box1'
const mine = { me: true }
type World = ReturnType<typeof world>

function world(quick: boolean) {
  const doc = createPageDoc('2026-11-29')
  const um = createUndoManager(doc, mine)
  let made: Editor | null = null
  // 상자를 만든 뒤에 편집기를 연다(상자 글 조각이 있어야 한다). 상자를 지우면 화면처럼 편집기도 내린다
  const open = () => (made ??= new Editor({ element: document.createElement('div'), extensions: textBoxExtensions(textBoxContent(doc, ID)) }))
  const close = () => {
    made?.destroy()
    made = null
  }
  // quick: 300ms 안에 이어 한 것처럼 사이에 단계를 끊지 않는다
  const step = (f: () => void) => {
    f()
    if (!quick) um.stopCapturing()
  }
  return {
    um,
    close,
    create: () => step(() => addTextBox(doc, { id: ID, x: 10, y: 10, width: 200, color: '#000', fontSize: 28, author: 'me' }, mine)),
    type: (t: string) => step(() => void open().chain().focus('end').insertContent(t).run()),
    size: () => step(() => void open().chain().selectAll().setFontSize('40px').run()),
    color: () => step(() => void open().chain().selectAll().setColor('#e5484d').run()),
    bold: () => step(() => void open().chain().selectAll().toggleBold().run()),
    remove: () => {
      step(() => deleteTextBox(doc, ID, mine))
      close()
    },
    boxes: () => readTextBoxes(doc).length,
    /** 글 상자 편집기가 그리는 모습(글 + 서식) */
    look: () => {
      const html = open().getHTML()
      close()
      return html
    },
  }
}

const FORMATS: Record<string, (w: World) => void> = {
  크기: (w) => w.size(),
  색: (w) => w.color(),
  굵게: (w) => w.bold(),
}

describe.each(Object.keys(FORMATS))('%s', (name) => {
  test.each([
    { quick: false, how: '단계마다 끊어서' },
    { quick: true, how: '300ms 안에 이어서' },
  ])('$how: 서식 → 지우기 → 되돌리기는 서식 그대로, 한 번 더 되돌리면 서식 전', ({ quick }) => {
    const w = world(quick)
    w.create()
    w.type('가나')
    const plain = w.look()
    const base = w.um.undoStack.length

    FORMATS[name](w)
    const formatted = w.look()
    expect(formatted).not.toBe(plain)
    // 서식 바꾸기는 따로 되돌릴 단계다
    expect(w.um.undoStack.length).toBe(base + 1)

    w.remove()
    expect(w.boxes()).toBe(0)
    expect(w.um.undoStack.length).toBe(base + 2)

    w.um.undo()
    expect(w.boxes()).toBe(1)
    expect(w.look()).toBe(formatted)

    w.um.undo()
    expect(w.boxes()).toBe(1)
    expect(w.look()).toBe(plain)
    w.close()
  })
})
