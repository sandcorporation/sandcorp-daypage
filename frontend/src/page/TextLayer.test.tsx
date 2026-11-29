import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as Y from 'yjs'
import { hasOpenLayer } from '../components/openLayer'
import { textBoxContent, textboxesMap } from './doc'
import { TextLayer } from './TextLayer'
import { createTextBoxAt } from './textbox'
import { PAN_START_EVENT } from './touchPan'
import { EditPreview } from './useEditTools'

beforeEach(() => {
  // jsdom에는 포인터 캡처가 없다
  HTMLElement.prototype.setPointerCapture = () => {}
  HTMLElement.prototype.releasePointerCapture = () => {}
})

function setup() {
  const doc = new Y.Doc()
  const id = createTextBoxAt(doc, { x: 300, y: 400 }, { color: '#000', author: '나' })
  const onFrameDown = vi.fn()
  const { container } = render(
    <div className="page-frame" onPointerDown={onFrameDown}>
      <TextLayer
        doc={doc}
        tool="select"
        scale={1}
        readOnly={false}
        origin="me"
        focusId={null}
        onFocusHandled={() => {}}
        onEditing={() => {}}
        editors={new Map()}
        me="나"
      />
    </div>,
  )
  const pos = () => {
    const m = textboxesMap(doc).get(id)!
    return { x: m.get('x') as number, y: m.get('y') as number }
  }
  const grip = screen.getByRole('button', { name: /글 상자 옮기기/ })
  const frame = container.querySelector('.page-frame') as HTMLElement
  // 만들 때 y는 줄에 맞춰 조정되므로 시작 위치는 읽어서 쓴다
  return { pos, grip, frame, onFrameDown, start: pos() }
}

describe('글 상자 끌기와 손가락 스크롤', () => {
  test('마우스로 손잡이를 끌면 옮겨진다(기준 동작)', () => {
    const { pos, grip, start } = setup()
    fireEvent.pointerDown(grip, { pointerId: 1, pointerType: 'mouse', clientX: 100, clientY: 100, buttons: 1 })
    fireEvent.pointerMove(grip, { pointerId: 1, pointerType: 'mouse', clientX: 160, clientY: 220, buttons: 1 })
    fireEvent.pointerUp(grip, { pointerId: 1, pointerType: 'mouse', clientX: 160, clientY: 220 })
    expect(pos().x).toBe(360)
    expect(pos().y).toBeGreaterThan(start.y)
  })

  test('손가락은 지면에도 알리고(전파), 손가락 스크롤이 시작되면 끌기를 거둬 상자가 움직이지 않는다', () => {
    const { pos, grip, frame, onFrameDown, start } = setup()
    fireEvent.pointerDown(grip, { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100, buttons: 1 })
    expect(onFrameDown).toHaveBeenCalledTimes(1)
    fireEvent.pointerMove(grip, { pointerId: 1, pointerType: 'touch', clientX: 110, clientY: 130, buttons: 1 })
    frame.dispatchEvent(new Event(PAN_START_EVENT))
    fireEvent.pointerMove(grip, { pointerId: 1, pointerType: 'touch', clientX: 160, clientY: 300, buttons: 1 })
    fireEvent.pointerUp(grip, { pointerId: 1, pointerType: 'touch', clientX: 160, clientY: 300 })
    expect(pos()).toEqual(start)
  })

  test('마우스 끌기는 지면에 전파하지 않는다(지면이 선택 상자를 그리지 않게)', () => {
    const { grip, onFrameDown } = setup()
    fireEvent.pointerDown(grip, { pointerId: 1, pointerType: 'mouse', clientX: 100, clientY: 100, buttons: 1 })
    expect(onFrameDown).not.toHaveBeenCalled()
  })

  test('브라우저가 포인터를 가져가면(pointercancel) 옮기지 않는다', () => {
    const { pos, grip, start } = setup()
    fireEvent.pointerDown(grip, { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100, buttons: 1 })
    fireEvent.pointerMove(grip, { pointerId: 1, pointerType: 'touch', clientX: 160, clientY: 220, buttons: 1 })
    fireEvent.pointerCancel(grip, { pointerId: 1, pointerType: 'touch' })
    expect(pos()).toEqual(start)
  })
})

describe('선택 도구로 섞어 고르기', () => {
  function setupSelect() {
    const doc = new Y.Doc()
    const id = createTextBoxAt(doc, { x: 300, y: 400 }, { color: '#000', author: '나' })
    const preview = new EditPreview()
    const props = {
      doc,
      tool: 'select' as const,
      scale: 1,
      readOnly: false,
      origin: 'me',
      focusId: null,
      onFocusHandled: () => {},
      onEditing: () => {},
      editors: new Map(),
      me: '나',
      editPreview: preview,
    }
    const { container, rerender } = render(<TextLayer {...props} />)
    const el = () => container.querySelector<HTMLElement>(`[data-box-id="${id}"]`)!
    return { id, preview, el, rerender, props }
  }

  test('상자 몸통은 지면이 받는다(선택 도구가 고르게), 손잡이는 상자가 받는다', () => {
    const { el } = setupSelect()
    expect(el().hasAttribute('data-page-ui')).toBe(false)
    expect(screen.getByRole('button', { name: /글 상자 옮기기/ }).hasAttribute('data-page-ui')).toBe(true)
  })

  test('묶음을 끄는 동안 고른 상자를 같은 만큼 옮겨 보이고, 고른 상자는 표시된다', () => {
    const { id, preview, el, rerender, props } = setupSelect()
    const left = el().style.left
    act(() => preview.setMove({ ids: [], texts: [id], m: [1, 0, 0, 1, 20, 32] }))
    expect(el().style.left).toBe(`${parseFloat(left) + 20}px`)
    act(() => preview.setMove(null))
    expect(el().style.left).toBe(left)
    rerender(<TextLayer {...props} selectedTexts={[id]} />)
    expect(el().classList.contains('is-picked')).toBe(true)
  })
})

describe('서식 막대 키보드·읽기 전용(#291)', () => {
  beforeEach(() => {
    // jsdom에는 ResizeObserver가 없다(편집 중 넘침 맞추기가 쓴다)
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  function mount(readOnly: boolean) {
    const doc = new Y.Doc()
    const id = createTextBoxAt(doc, { x: 300, y: 400 }, { color: '#000', author: '나' })
    render(
      <div className="page-frame">
        <TextLayer
          doc={doc}
          tool="text"
          scale={1}
          readOnly={readOnly}
          origin="me"
          focusId={null}
          onFocusHandled={() => {}}
          onEditing={() => {}}
          editors={new Map()}
          me="나"
        />
      </div>,
    )
    const pos = () => {
      const m = textboxesMap(doc).get(id)!
      return { x: m.get('x') as number, y: m.get('y') as number }
    }
    return { pos }
  }

  test('키보드(Enter)로 서식 막대를 열면 막대 첫 단추로 초점이 가고, Esc로 닫으면 글 상자로 돌아온다', async () => {
    mount(false)
    const grip = screen.getByRole('button', { name: /글 상자 옮기기/ })
    grip.focus()
    await userEvent.keyboard('{Enter}')
    const bar = screen.getByRole('toolbar', { name: '글자 서식' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '굵게' }))
    // 막대 안에서 Tab으로 다음 단추로 간다(막대가 닫히지 않는다)
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '기울임' }))
    expect(bar).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('toolbar', { name: '글자 서식' })).not.toBeInTheDocument()
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '글 상자' }))
  })

  test('열린 서식 막대는 Esc가 먼저 닫을 것으로 잡히고, 초점이 막대 밖으로 나가면 닫힌다', async () => {
    mount(false)
    const outside = document.body.appendChild(document.createElement('button'))
    screen.getByRole('button', { name: /글 상자 옮기기/ }).focus()
    await userEvent.keyboard('{Enter}')
    expect(hasOpenLayer()).toBe(true)
    act(() => outside.focus())
    expect(screen.queryByRole('toolbar', { name: '글자 서식' })).not.toBeInTheDocument()
    expect(hasOpenLayer()).toBe(false)
    outside.remove()
  })

  test('읽기 전용 글 상자는 aria-readonly="true"', () => {
    mount(true)
    expect(screen.getByRole('textbox', { name: '글 상자' })).toHaveAttribute('aria-readonly', 'true')
  })

  test('편집할 수 있는 글 상자에는 aria-readonly가 없다', () => {
    mount(false)
    expect(screen.getByRole('textbox', { name: '글 상자' })).not.toHaveAttribute('aria-readonly')
  })

  test('편집기 안의 Shift+화살표·Shift+End는 상자 옮기기가 가로채지 않는다', () => {
    const { pos } = mount(false)
    const start = pos()
    const editor = screen.getByRole('textbox', { name: '글 상자' })
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'End']) {
      const ev = new KeyboardEvent('keydown', { key, shiftKey: true, bubbles: true, cancelable: true })
      editor.dispatchEvent(ev)
      expect(ev.defaultPrevented).toBe(false)
    }
    expect(pos()).toEqual(start)
  })
})

describe('쓰는 중 누른 곳과 다른 도구의 글 상자(#325)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  function mount(tool: 'text' | 'pen', onEditText = vi.fn()) {
    const doc = new Y.Doc()
    createTextBoxAt(doc, { x: 300, y: 400 }, { color: '#000', author: '나' })
    render(
      <>
        <div className="view-dock" data-keeps-editing="">
          <button type="button">확대</button>
        </div>
        <nav className="toolbar">
          <button type="button">펜</button>
        </nav>
        <div className="page-frame">
          <TextLayer
            doc={doc}
            tool={tool}
            scale={1}
            readOnly={false}
            origin="me"
            focusId={null}
            onFocusHandled={() => {}}
            onEditing={() => {}}
            editors={new Map()}
            me="나"
            onEditText={onEditText}
          />
        </div>
      </>,
    )
    return { editor: screen.getByRole('textbox', { name: '글 상자' }), onEditText }
  }

  test('쓰는 중 보기 단추를 누르면 초점을 빼앗지 않고, 도구 단추는 빼앗는다', () => {
    const { editor } = mount('text')
    act(() => editor.focus())
    // fireEvent는 기본 동작을 막았으면 false
    expect(fireEvent.mouseDown(screen.getByRole('button', { name: '확대' }))).toBe(false)
    expect(fireEvent.mouseDown(screen.getByRole('button', { name: '펜' }))).toBe(true)
  })

  test('쓰는 중이 아니면 보기 단추가 평소처럼 초점을 받는다', () => {
    mount('text')
    expect(fireEvent.mouseDown(screen.getByRole('button', { name: '확대' }))).toBe(true)
  })

  test('펜 도구에서 Tab으로 온 상자는 고칠 길을 읽어 주고, Enter를 치면 글씨 도구로 바꾼다(줄을 바꾸지 않는다)', () => {
    const { editor, onEditText } = mount('pen')
    expect(editor).toHaveAttribute('aria-description', 'Enter나 글자를 치면 글씨 도구로 바꿔 고쳐요')
    act(() => editor.focus())
    fireEvent.keyDown(editor, { key: 'Tab' })
    expect(onEditText).not.toHaveBeenCalled()
    fireEvent.keyDown(editor, { key: 'Enter' })
    expect(onEditText).toHaveBeenCalledTimes(1)
    expect(editor.querySelectorAll('p')).toHaveLength(1)
  })

  test('글씨 도구에서는 고칠 길을 읽지 않고 Enter는 줄을 바꾼다', () => {
    const { editor, onEditText } = mount('text')
    expect(editor).not.toHaveAttribute('aria-description')
    act(() => editor.focus())
    fireEvent.keyDown(editor, { key: 'Enter' })
    expect(onEditText).not.toHaveBeenCalled()
  })
})

// #358 키보드로 고른 글자에 Ctrl+B 한 번: 고른 범위 전체가 굵어지고 고른 범위는 남는다. 편집기가 selectionchange를 읽기 전에 키가 온다.
describe('키보드로 고른 글자에 Ctrl+B(#358)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  function mount(text: string) {
    const doc = new Y.Doc()
    const id = createTextBoxAt(doc, { x: 300, y: 400 }, { color: '#000', author: '나' })
    const p = new Y.XmlElement('paragraph')
    p.insert(0, [new Y.XmlText(text)])
    textBoxContent(doc, id)!.insert(0, [p])
    render(
      <div className="page-frame">
        <TextLayer doc={doc} tool="text" scale={1} readOnly={false} origin="me" focusId={null} onFocusHandled={() => {}} onEditing={() => {}} editors={new Map()} me="나" />
      </div>,
    )
    return screen.getByRole('textbox', { name: '글 상자' })
  }

  const CASES = [
    { text: '오늘은 어디가?', at: '끝을', from: 6, to: 8 },
    { text: '오늘은 어디가?', at: '가운데를', from: 2, to: 5 },
    { text: 'hello world', at: '끝을', from: 6, to: 11 },
    { text: 'hello world', at: '가운데를', from: 3, to: 8 },
  ]
  for (const via of ['tab', 'click'] as const) {
    for (const c of CASES) {
      test(`${via}로 들어간 상자, 「${c.text}」 ${c.at} Shift+←로 고름 → Ctrl+B 한 번에 고른 범위 전체가 굵고 선택이 남는다`, async () => {
        const editor = mount(c.text)
        if (via === 'click') await userEvent.click(editor)
        else for (let i = 0; i < 5 && document.activeElement !== editor; i++) await userEvent.tab()
        expect(document.activeElement).toBe(editor)
        // Shift+←: 화면 선택만 바뀌고(끝 → 앞으로) 편집기는 아직 읽지 않았다
        const node = editor.querySelector('p')!.firstChild!
        window.getSelection()!.setBaseAndExtent(node, c.to, node, c.from)
        const want = c.text.slice(c.from, c.to)
        fireEvent.keyDown(editor, { key: 'b', code: 'KeyB', ctrlKey: true })
        expect([...editor.querySelectorAll('strong')].map((s) => s.textContent)).toEqual([want])
        expect(editor.textContent).toBe(c.text)
        expect(window.getSelection()!.toString()).toBe(want)
      })
    }
  }
})
