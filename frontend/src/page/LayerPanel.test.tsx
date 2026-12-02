import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { type ComponentProps } from 'react'
import * as Y from 'yjs'
import { addStroke, createPageDoc, type Stroke } from './doc'
import { addLayer, BASE_LAYER_ID, MAX_LAYERS, readLayers } from './layers'
import { LayerPanel } from './LayerPanel'

function stroke(partial: Partial<Stroke>): Stroke {
  return { id: 's', tool: 'pen', color: '#000000', width: 6, points: [0, 0, 0.5], author: '졸린 수달', createdAt: 0, ...partial }
}

type Props = ComponentProps<typeof LayerPanel>

function setup(doc: Y.Doc, over: Partial<Props> = {}) {
  const props: Props = {
    doc,
    current: readLayers(doc).at(-1)!.id,
    onCurrent: vi.fn(),
    hidden: new Set(),
    onToggleHidden: vi.fn(),
    ...over,
  }
  render(<LayerPanel {...props} />)
  return props
}

const rows = () => screen.getAllByRole('listitem')

/** 레이어를 고르는 버튼 이름: '레이어 1 그리는 레이어로 고르기'. 지금 그리는 레이어인지는 이름이 아니라 눌림(aria-pressed)으로만 말한다 */
const pick = (name: string) => `${name} 그리는 레이어로 고르기`

describe('레이어 목록', () => {
  test('처음에는 기본 레이어 하나와 획 수·그린 사람이 보인다', () => {
    const doc = createPageDoc('2026-10-16')
    addStroke(doc, stroke({ id: 'a' }))
    addStroke(doc, stroke({ id: 'b', author: '푸른 펭귄' }))
    setup(doc)
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toHaveTextContent('레이어 1')
    expect(rows()[0]).toHaveTextContent('획 2개')
    expect(rows()[0]).toHaveTextContent('졸린 수달, 푸른 펭귄')
  })

  test('위에 있는 레이어가 목록 위에 보이고, 지금 그리는 레이어가 표시된다', () => {
    const doc = createPageDoc('2026-10-16')
    const top = addLayer(doc)!
    setup(doc, { current: top })
    expect(rows().map((r) => within(r).getByText(/^레이어 \d$/).textContent)).toEqual(['레이어 2', '레이어 1'])
    expect(within(rows()[0]).getByRole('button', { name: pick('레이어 2') })).toHaveAttribute('aria-pressed', 'true')
  })

  test('레이어를 누르면 지금 그리는 레이어로 고른다', async () => {
    const doc = createPageDoc('2026-10-16')
    addLayer(doc)
    const props = setup(doc)
    await userEvent.click(screen.getByRole('button', { name: pick('레이어 1') }))
    expect(props.onCurrent).toHaveBeenCalledWith(BASE_LAYER_ID)
  })

  test('새 레이어를 만들면 목록에 생기고 지금 그리는 레이어가 된다', async () => {
    const doc = createPageDoc('2026-10-16')
    const props = setup(doc)
    await userEvent.click(screen.getByRole('button', { name: '+ 새 레이어' }))
    expect(rows()).toHaveLength(2)
    expect(props.onCurrent).toHaveBeenCalledWith(readLayers(doc)[1].id)
  })

  test(`${MAX_LAYERS}개가 되면 더 만들 수 없다`, () => {
    const doc = createPageDoc('2026-10-16')
    for (let i = 1; i < MAX_LAYERS; i++) addLayer(doc)
    setup(doc)
    // disabled면 마지막 레이어를 만든 초점이 body로 빠진다
    const add = screen.getByRole('button', { name: '+ 새 레이어' })
    expect(add).not.toBeDisabled()
    expect(add).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(add)
    expect(rows()).toHaveLength(MAX_LAYERS)
    expect(screen.getByText(new RegExp(`${MAX_LAYERS}개까지`))).toBeInTheDocument()
  })

  test('다른 사람이 레이어를 만들면 목록이 바로 바뀐다', () => {
    const doc = createPageDoc('2026-10-16')
    setup(doc)
    act(() => void addLayer(doc))
    expect(rows()).toHaveLength(2)
  })
})

describe('이름·순서·숨기기·불투명도', () => {
  test('눈을 누르면 내 화면에서 숨긴다(문서는 그대로)', async () => {
    const doc = createPageDoc('2026-10-16')
    const before = Y.encodeStateAsUpdate(doc)
    const props = setup(doc)
    await userEvent.click(screen.getByRole('button', { name: '레이어 1 보이기' }))
    expect(props.onToggleHidden).toHaveBeenCalledWith(BASE_LAYER_ID)
    expect(Y.encodeStateAsUpdate(doc)).toEqual(before)
  })

  test('보이는 레이어의 보이기 단추는 눌림이다', () => {
    setup(createPageDoc('2026-10-16'))
    expect(screen.getByRole('button', { name: '레이어 1 보이기', pressed: true })).toBeInTheDocument()
  })

  test('숨긴 레이어는 보이기 단추가 풀리고 흐리게 보인다', () => {
    const doc = createPageDoc('2026-10-16')
    setup(doc, { hidden: new Set([BASE_LAYER_ID]) })
    expect(screen.getByRole('button', { name: '레이어 1 보이기', pressed: false })).toBeInTheDocument()
    expect(rows()[0]).toHaveTextContent('내 화면에서 숨김')
  })

  test('이름을 바꾼다(Enter로 저장, Esc로 취소)', async () => {
    const doc = createPageDoc('2026-10-16')
    setup(doc)
    await userEvent.click(screen.getByRole('button', { name: '레이어 1 이름 바꾸기' }))
    const input = screen.getByRole('textbox', { name: '레이어 이름' })
    await userEvent.clear(input)
    await userEvent.type(input, '밑그림{Enter}')
    expect(readLayers(doc)[0].name).toBe('밑그림')
    await userEvent.click(screen.getByRole('button', { name: '밑그림 이름 바꾸기' }))
    await userEvent.type(screen.getByRole('textbox', { name: '레이어 이름' }), '엉뚱{Escape}')
    expect(readLayers(doc)[0].name).toBe('밑그림')
  })

  test('지금 그리는 레이어의 불투명도를 바꾼다', () => {
    const doc = createPageDoc('2026-10-16')
    setup(doc)
    const slider = screen.getByRole('slider', { name: '불투명도' })
    act(() => {
      fireEvent.change(slider, { target: { value: '40' } })
    })
    expect(readLayers(doc)[0].opacity).toBe(0.4)
  })

  // jsdom에는 배치가 없어 줄마다 세로 자리를 정해 둔다(위에서부터 50px씩)
  function layoutRows() {
    rows().forEach((li, i) => {
      li.getBoundingClientRect = () => ({ top: i * 50, bottom: i * 50 + 50, left: 0, right: 300, width: 300, height: 50, x: 0, y: i * 50, toJSON() {} })
    })
  }
  const pointer = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', target: Element | Window, clientY: number, pointerType = 'touch') =>
    fireEvent[type](target, { pointerId: 7, pointerType, clientX: 10, clientY, button: 0, buttons: 1 })

  test('아이패드: 손잡이를 손가락으로 끌어 놓으면 순서가 바뀌고, 끄는 동안 놓을 자리가 보인다', () => {
    const doc = createPageDoc('2026-10-16')
    const top = addLayer(doc)!
    setup(doc)
    layoutRows()
    const [topRow, baseRow] = rows()
    act(() => void pointer('pointerDown', within(baseRow).getByRole('button', { name: '레이어 1 순서 바꾸기' }), 75))
    act(() => void pointer('pointerMove', window, 20))
    expect(topRow).toHaveClass('drop-above')
    expect(baseRow).toHaveClass('dragging')
    act(() => void pointer('pointerUp', window, 20))
    expect(readLayers(doc).map((l) => l.id)).toEqual([top, BASE_LAYER_ID])
    expect(topRow).not.toHaveClass('drop-above')
  })

  test('마우스는 줄 어디서든 끌 수 있고, 끈 뒤에는 줄을 고르지 않는다. 조금만 움직이면 그냥 누르기다', () => {
    const doc = createPageDoc('2026-10-16')
    const top = addLayer(doc)!
    const props = setup(doc)
    layoutRows()
    const basePick = () => within(rows()[1]).getByRole('button', { name: pick('레이어 1') })
    act(() => void pointer('pointerDown', basePick(), 75, 'mouse'))
    act(() => void pointer('pointerMove', window, 20, 'mouse'))
    act(() => void pointer('pointerUp', window, 20, 'mouse'))
    fireEvent.click(rows()[0].querySelector('.layer-pick')!)
    expect(readLayers(doc).map((l) => l.id)).toEqual([top, BASE_LAYER_ID])
    expect(props.onCurrent).not.toHaveBeenCalled()

    layoutRows()
    const row = rows()[1]
    act(() => void pointer('pointerDown', row.querySelector('.layer-pick')!, 75, 'mouse'))
    act(() => void pointer('pointerMove', window, 78, 'mouse'))
    act(() => void pointer('pointerUp', window, 78, 'mouse'))
    fireEvent.click(row.querySelector('.layer-pick')!)
    expect(props.onCurrent).toHaveBeenCalledTimes(1)
  })

  test('손가락으로 줄을 끌면 순서를 바꾸지 않는다(목록 스크롤)', () => {
    const doc = createPageDoc('2026-10-16')
    const top = addLayer(doc)!
    setup(doc)
    layoutRows()
    act(() => void pointer('pointerDown', rows()[1].querySelector('.layer-pick')!, 75))
    act(() => void pointer('pointerMove', window, 20))
    act(() => void pointer('pointerUp', window, 20))
    expect(readLayers(doc).map((l) => l.id)).toEqual([BASE_LAYER_ID, top])
  })

  test('키보드로 위·아래로 옮긴다(Alt+화살표)', async () => {
    const doc = createPageDoc('2026-10-16')
    const top = addLayer(doc)!
    setup(doc)
    screen.getByRole('button', { name: pick('레이어 1') }).focus()
    await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}')
    expect(readLayers(doc).map((l) => l.id)).toEqual([top, BASE_LAYER_ID])
  })
})

describe('잠그기', () => {
  test('자물쇠로 잠그고 풀면 문서에 반영되고, 잠김이 보인다', async () => {
    const doc = createPageDoc('2026-10-16')
    setup(doc)
    await userEvent.click(screen.getByRole('button', { name: '레이어 1 잠그기', pressed: false }))
    expect(readLayers(doc)[0].locked).toBe(true)
    expect(rows()[0]).toHaveTextContent('잠김')
    await userEvent.click(screen.getByRole('button', { name: '레이어 1 잠그기', pressed: true }))
    expect(readLayers(doc)[0].locked).toBe(false)
  })
})

describe('지우기', () => {
  test('확인을 받은 뒤 레이어와 그 획을 지운다', async () => {
    const doc = createPageDoc('2026-10-16')
    const top = addLayer(doc)!
    addStroke(doc, stroke({ id: 'a', layer: top, author: '푸른 펭귄' }))
    setup(doc)
    await userEvent.click(screen.getByRole('button', { name: '레이어 2 지우기' }))
    const dialog = screen.getByRole('alertdialog', { name: '레이어 지우기 — ‘레이어 2’' })
    expect(dialog).toHaveTextContent('획 1개')
    expect(dialog).toHaveTextContent('푸른 펭귄')
    await userEvent.click(within(dialog).getByRole('button', { name: '지우기' }))
    expect(readLayers(doc).map((l) => l.id)).toEqual([BASE_LAYER_ID])
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    // 지운 레이어의 단추는 사라졌으니 목록 아래 단추로
    expect(screen.getByRole('button', { name: '+ 새 레이어' })).toHaveFocus()
  })

  test('취소하면 그대로다', async () => {
    const doc = createPageDoc('2026-10-16')
    addLayer(doc)
    setup(doc)
    await userEvent.click(screen.getByRole('button', { name: '레이어 2 지우기' }))
    await userEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(readLayers(doc)).toHaveLength(2)
  })

  test.each(['{Enter}', '{Escape}'])('이름 바꾸기를 %s로 끝내면 초점이 이름 바꾸기 단추로 돌아온다', async (key) => {
    const doc = createPageDoc('2026-10-16')
    setup(doc)
    await userEvent.click(screen.getByRole('button', { name: '레이어 1 이름 바꾸기' }))
    await userEvent.keyboard(key)
    expect(screen.getByRole('button', { name: '레이어 1 이름 바꾸기' })).toHaveFocus()
  })

  test('마지막 남은 레이어는 지울 수 없다', () => {
    const doc = createPageDoc('2026-10-16')
    setup(doc)
    expect(screen.getByRole('button', { name: '레이어 1 지우기' })).toBeDisabled()
  })
})

describe('화면에 표시', () => {
  test('레이어 줄에 올리면 그 레이어를 강조하고, 떼면 푼다', async () => {
    const doc = createPageDoc('2026-10-16')
    const top = addLayer(doc)!
    const onHighlight = vi.fn()
    setup(doc, { onHighlight })
    await userEvent.hover(rows()[0])
    expect(onHighlight).toHaveBeenLastCalledWith(top)
    await userEvent.unhover(rows()[0])
    expect(onHighlight).toHaveBeenLastCalledWith(null)
  })

  test('패널이 닫히면 강조를 푼다', () => {
    const doc = createPageDoc('2026-10-16')
    const onHighlight = vi.fn()
    render(
      <LayerPanel doc={doc} current={BASE_LAYER_ID} onCurrent={vi.fn()} hidden={new Set()} onToggleHidden={vi.fn()} onHighlight={onHighlight} />,
    ).unmount()
    expect(onHighlight).toHaveBeenLastCalledWith(null)
  })
})

test('새 레이어·순서 바꾸기·지우기는 한 일을 알린다', async () => {
  setup(createPageDoc('2026-10-16'))
  const said = screen.getByRole('status')
  await userEvent.click(screen.getByRole('button', { name: '+ 새 레이어' }))
  expect(said).toHaveTextContent('새 레이어를 만들었어요')
  screen.getByRole('button', { name: '레이어 2 순서 바꾸기' }).focus()
  await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}')
  expect(said).toHaveTextContent('레이어 2 순서를 바꿨어요')
  await userEvent.click(screen.getByRole('button', { name: '레이어 2 지우기' }))
  await userEvent.click(screen.getByRole('button', { name: '지우기' }))
  expect(said).toHaveTextContent('‘레이어 2’ 레이어를 지웠어요')
})
