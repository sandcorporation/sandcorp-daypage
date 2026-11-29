import { Editor } from '@tiptap/react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { textBoxExtensions } from './editorExtensions'
import { FormatBar } from './FormatBar'

function setup(noteColors: string[] = []) {
  const editor = new Editor({ extensions: textBoxExtensions(), content: '<p>안녕</p>' })
  editor.commands.selectAll()
  render(<FormatBar editor={editor} scale={1} noteColors={noteColors} />)
  return editor
}

const colorOf = (editor: Editor) => editor.getAttributes('textStyle').color as string | undefined

test('글자 색 버튼을 누르면 기본 글자 색과 노트 색이 펼쳐진다', async () => {
  setup(['#16794f'])
  expect(screen.queryByRole('button', { name: '글자 색 노트 색 #16794f' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /^글자 색:/ }))
  expect(screen.getByRole('button', { name: '글자 색 잉크 파랑' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '글자 색 노트 색 #16794f' })).toBeInTheDocument()
})

test('노트 색으로 글자 색을 바꾸고, 기본 색으로 되돌린다', async () => {
  const editor = setup(['#16794f'])
  await userEvent.click(screen.getByRole('button', { name: /^글자 색:/ }))
  await userEvent.click(screen.getByRole('button', { name: '글자 색 노트 색 #16794f' }))
  expect(colorOf(editor)).toBe('#16794f')
  await userEvent.click(screen.getByRole('button', { name: /^글자 색:/ }))
  await userEvent.click(screen.getByRole('button', { name: '글자 색 상자 기본색' }))
  expect(colorOf(editor)).toBeUndefined()
})

test('노트 색이 없어도 기본 글자 색은 고를 수 있다', async () => {
  const editor = setup()
  await userEvent.click(screen.getByRole('button', { name: /^글자 색:/ }))
  await userEvent.click(screen.getByRole('button', { name: '글자 색 주황' }))
  expect(colorOf(editor)).toBe('#C2410C')
})

const sizeOf = (editor: Editor) => editor.getAttributes('textStyle').fontSize as string | undefined

test('글자 크기를 px로 한 단계(2px)씩 키우고 줄인다. 지금 크기는 상자 기본 크기에서 시작한다', async () => {
  const editor = new Editor({ extensions: textBoxExtensions(), content: '<p>안녕</p>' })
  editor.commands.selectAll()
  render(<FormatBar editor={editor} scale={1} baseSize={28} />)
  expect(screen.getByText('28px')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '글자 크기 2px 크게' }))
  expect(sizeOf(editor)).toBe('30px')
  expect(await screen.findByText('30px')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '글자 크기 2px 작게' }))
  await userEvent.click(screen.getByRole('button', { name: '글자 크기 2px 작게' }))
  expect(sizeOf(editor)).toBe('26px')
})

test('작게·크게 프리셋을 고른 글자는 상자 기본 크기에 비율을 곱한 px로 보인다', async () => {
  const editor = new Editor({ extensions: textBoxExtensions(), content: '<p>안녕</p>' })
  editor.commands.selectAll()
  render(<FormatBar editor={editor} scale={1} baseSize={20} />)
  await userEvent.click(screen.getByRole('button', { name: '글자 크기 크게' }))
  expect(await screen.findByText('23px')).toBeInTheDocument()
})

// #301 ⠿로 열면 커서가 글 끝에 접혀 있다: 서식은 이미 쓴 글 전체에 걸리고, 눌림 표시는 글의 실제 서식이다.
function collapsed(html = '<p>안녕</p>') {
  const editor = new Editor({ extensions: textBoxExtensions(), content: html })
  editor.commands.focus('end')
  render(<FormatBar editor={editor} scale={1} />)
  return editor
}

test('#301 접힌 커서에서 굵게·크기·색을 누르면 이미 쓴 글 전체에 걸리고 커서는 제자리다', async () => {
  const editor = collapsed()
  const end = editor.state.selection.from
  expect(screen.getByRole('button', { name: '굵게' })).toHaveAttribute('aria-pressed', 'false')
  await userEvent.click(screen.getByRole('button', { name: '굵게' }))
  await userEvent.click(screen.getByRole('button', { name: '글자 크기 크게' }))
  await userEvent.click(screen.getByRole('button', { name: /^글자 색:/ }))
  await userEvent.click(screen.getByRole('button', { name: '글자 색 주황' }))
  expect(editor.getHTML()).toMatch(/<strong>.*안녕.*<\/strong>/)
  expect(editor.getHTML()).toContain('color: rgb(194, 65, 12)')
  expect(editor.getHTML()).toContain('font-size')
  expect(editor.state.selection.empty).toBe(true)
  expect(editor.state.selection.from).toBe(end)
  expect(screen.getByRole('button', { name: '굵게' })).toHaveAttribute('aria-pressed', 'true')
  await userEvent.click(screen.getByRole('button', { name: '굵게' }))
  expect(editor.getHTML()).not.toContain('<strong>')
})

test('#301 글 일부만 굵으면 접힌 커서의 굵게는 눌리지 않은 것으로 보이고, 누르면 전체가 굵어진다', async () => {
  const editor = collapsed('<p><strong>안</strong>녕</p>')
  expect(screen.getByRole('button', { name: '굵게' })).toHaveAttribute('aria-pressed', 'false')
  await userEvent.click(screen.getByRole('button', { name: '굵게' }))
  expect(editor.getHTML()).toBe('<p><strong>안녕</strong></p>')
})

test('#301 글을 고르면 고른 범위에만 건다', async () => {
  const editor = new Editor({ extensions: textBoxExtensions(), content: '<p>안녕</p>' })
  editor.commands.setTextSelection({ from: 1, to: 2 })
  render(<FormatBar editor={editor} scale={1} />)
  await userEvent.click(screen.getByRole('button', { name: '굵게' }))
  expect(editor.getHTML()).toBe('<p><strong>안</strong>녕</p>')
})

// #306 크기·색이 섞인 상자: 막대는 값을 비워 「섞임」으로 보이고, −/+는 조각마다 저마다 2px씩 바꾼다
test('#306 섞인 크기·색은 섞임으로 보이고 프리셋은 눌리지 않는다', () => {
  collapsed('<p><span style="font-size: 40px; color: #2A47B0">안</span>녕</p>')
  expect(screen.getByText('섞임')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '글자 색: 섞임' })).toBeInTheDocument()
  for (const name of ['글자 크기 작게', '글자 크기 보통', '글자 크기 크게']) {
    expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false')
  }
})

test('#306 섞인 크기에서 +는 다른 조각 크기를 덮지 않고 저마다 2px 키운다', async () => {
  const editor = new Editor({ extensions: textBoxExtensions(), content: '<p><span style="font-size: 40px">안</span>녕</p>' })
  editor.commands.focus('end')
  render(<FormatBar editor={editor} scale={1} baseSize={28} />)
  await userEvent.click(screen.getByRole('button', { name: '글자 크기 2px 크게' }))
  expect(editor.getHTML()).toBe('<p><span style="font-size: 42px;">안</span><span style="font-size: 30px;">녕</span></p>')
  expect(screen.getByText('섞임')).toBeInTheDocument()
})

test.each([
  { name: '모든 조각이 가장 크면 +를 막는다', html: '<p><span style="font-size: 72px">안녕</span></p>', plus: false },
  { name: '하나라도 작으면 +를 누를 수 있다', html: '<p><span style="font-size: 72px">안</span><span style="font-size: 60px">녕</span></p>', plus: true },
])('#306 $name', ({ html, plus }) => {
  collapsed(html)
  const button = screen.getByRole('button', { name: '글자 크기 2px 크게' })
  if (plus) expect(button).toBeEnabled()
  else expect(button).toBeDisabled()
})
