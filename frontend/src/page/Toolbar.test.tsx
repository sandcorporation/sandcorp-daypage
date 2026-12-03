import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { type ComponentProps } from 'react'
import { Toolbar } from './Toolbar'
import { PHONE_QUERY, TOUCH_ONLY_QUERY } from '../components/useIsPhone'
import { ShapePicker } from './ShapePicker'

type Props = ComponentProps<typeof Toolbar>

function setup(over: Partial<Props> = {}) {
  const props: Props = {
    tool: 'pen',
    ink: '#2A47B0',
    widthLevel: 1,
    canUndo: false,
    canRedo: false,
    onTool: vi.fn(),
    onInk: vi.fn(),
    onWidth: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    font: 'pen',
    onFont: vi.fn(),
    showFont: false,
    brush: 'ballpoint',
    onBrush: vi.fn(),
    shape: 'rect',
    onShape: vi.fn(),
    pressure: true,
    onPressure: vi.fn(),
    noteColors: [],
    onAddColor: vi.fn(async () => {}),
    ...over,
  }
  render(<Toolbar {...props} />)
  return props
}

describe('펜 종류', () => {
  test('펜이 골라진 채로 펜을 다시 누르면 펜 종류 창이 열린다', async () => {
    const props = setup({ tool: 'pen' })
    await userEvent.click(screen.getByRole('button', { name: /^펜/ }))
    expect(screen.getByRole('dialog', { name: '펜' })).toBeInTheDocument()
    expect(props.onTool).not.toHaveBeenCalled()
  })

  test('다른 도구일 때 펜을 누르면 펜으로 바뀌기만 한다', async () => {
    const props = setup({ tool: 'eraser' })
    await userEvent.click(screen.getByRole('button', { name: /^펜/ }))
    expect(props.onTool).toHaveBeenCalledWith('pen')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('붓펜을 고르면 알리고 창을 닫는다. 지금 펜 종류가 표시된다', async () => {
    const props = setup({ tool: 'pen', brush: 'ballpoint' })
    await userEvent.click(screen.getByRole('button', { name: /^펜/ }))
    expect(screen.getByRole('button', { name: /^볼펜/ })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: /^붓펜/ }))
    expect(props.onBrush).toHaveBeenCalledWith('brushpen')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('펜 종류 창에서 필압 따라 굵기 바꾸기를 끌 수 있다', async () => {
    const props = setup({ tool: 'pen', pressure: true })
    await userEvent.click(screen.getByRole('button', { name: /^펜/ }))
    const box = screen.getByRole('checkbox', { name: '필압 따라 굵기 바꾸기' })
    expect(box).toBeChecked()
    await userEvent.click(box)
    expect(props.onPressure).toHaveBeenCalledWith(false)
  })

  test('펜 버튼 이름에 지금 펜 종류가 들어 있다', () => {
    setup({ brush: 'brushpen' })
    expect(screen.getByRole('button', { name: '펜 (붓펜)' })).toBeInTheDocument()
  })
})

describe('잉크(색)', () => {
  const openInk = () => userEvent.click(screen.getByRole('button', { name: /^잉크:/ }))

  test('도구 막대에는 지금 고른 잉크 하나만 보인다', () => {
    setup({ noteColors: ['#16794f', '#8b5cf6'], ink: '#8b5cf6' })
    expect(screen.getByRole('button', { name: '잉크: 노트 색 #8b5cf6' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '잉크 파랑' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '노트 색 #16794f' })).not.toBeInTheDocument()
  })

  test('잉크 창에서 기본 잉크와 노트 색을 고른다. 고르면 창이 닫힌다', async () => {
    const props = setup({ noteColors: ['#16794f', '#8b5cf6'], ink: '#8b5cf6' })
    await openInk()
    expect(screen.getByRole('dialog', { name: '잉크' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '잉크 파랑' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '노트 색 #8b5cf6' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: '노트 색 #16794f' }))
    expect(props.onInk).toHaveBeenCalledWith('#16794f')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('새 색 만들기로 색 코드를 넣어 노트 색으로 더한다', async () => {
    const props = setup()
    await openInk()
    await userEvent.click(screen.getByRole('button', { name: '+ 새 색 만들기' }))
    expect(screen.getByRole('dialog', { name: '새 색 만들기' })).toBeInTheDocument()
    const input = screen.getByRole('textbox', { name: '색 코드' })
    await userEvent.clear(input)
    await userEvent.type(input, '#12AB34')
    await userEvent.click(screen.getByRole('button', { name: '이 색 더하기' }))
    expect(props.onAddColor).toHaveBeenCalledWith('#12ab34')
    expect(props.onInk).toHaveBeenCalledWith('#12ab34')
  })

  test('새 색 만들기에서 뒤로 가면 잉크 목록으로 돌아간다', async () => {
    setup()
    await openInk()
    await userEvent.click(screen.getByRole('button', { name: '+ 새 색 만들기' }))
    await userEvent.click(screen.getByRole('button', { name: '잉크 목록으로' }))
    expect(screen.getByRole('dialog', { name: '잉크' })).toBeInTheDocument()
  })

  test('추천 색을 누르면 그 색이 골라진다', async () => {
    const props = setup()
    await openInk()
    await userEvent.click(screen.getByRole('button', { name: '+ 새 색 만들기' }))
    await userEvent.click(screen.getByRole('button', { name: '추천 색 #0e7490' }))
    expect(screen.getByRole('textbox', { name: '색 코드' })).toHaveValue('#0e7490')
    await userEvent.click(screen.getByRole('button', { name: '이 색 더하기' }))
    expect(props.onAddColor).toHaveBeenCalledWith('#0e7490')
  })

  test('형식이 틀린 색 코드는 더할 수 없다', async () => {
    setup()
    await openInk()
    await userEvent.click(screen.getByRole('button', { name: '+ 새 색 만들기' }))
    const input = screen.getByRole('textbox', { name: '색 코드' })
    await userEvent.clear(input)
    await userEvent.type(input, '#12')
    expect(screen.getByRole('button', { name: '이 색 더하기' })).toBeDisabled()
  })

  test('노트 색이 가득 차면 더하기 대신 안내를 본다', async () => {
    setup({ noteColors: ['#000001', '#000002', '#000003', '#000004', '#000005', '#000006', '#000007', '#000008'] })
    await openInk()
    await userEvent.click(screen.getByRole('button', { name: '+ 새 색 만들기' }))
    expect(screen.getByRole('button', { name: '이 색 더하기' })).toBeDisabled()
    expect(screen.getByText(/8개까지/)).toBeInTheDocument()
  })

  test('새 색 만들기에서 노트 색을 뺄 수 있다', async () => {
    const onRemoveColor = vi.fn()
    setup({ noteColors: ['#16794f'], onRemoveColor })
    await openInk()
    await userEvent.click(screen.getByRole('button', { name: '+ 새 색 만들기' }))
    await userEvent.click(screen.getByRole('button', { name: '노트 색 #16794f 빼기' }))
    expect(onRemoveColor).toHaveBeenCalledWith('#16794f')
  })
})

test('레이어 버튼으로 레이어 패널을 열고 닫는다', async () => {
  setup({ layerPanel: <p>패널 내용</p> })
  const button = screen.getByRole('button', { name: '레이어' })
  // 창을 여닫는 단추지 켜고 끄는 도구가 아니다: 열림은 aria-expanded 로만 말하고 「눌림」을 함께 읽히지 않는다
  expect(button).not.toHaveAttribute('aria-pressed')
  expect(button).toHaveAttribute('aria-expanded', 'false')
  await userEvent.click(button)
  expect(screen.getByRole('dialog', { name: '레이어' })).toHaveTextContent('패널 내용')
  expect(button).toHaveAttribute('aria-expanded', 'true')
  expect(button).not.toHaveAttribute('aria-pressed')
  await userEvent.click(button)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

describe('도형', () => {
  test('도형 단추는 지금 도형을 작은 글로 보이고 이름에 담는다(#443-32)', () => {
    setup({ shape: 'arrow' })
    expect(screen.getByRole('button', { name: '도형: 화살표' })).toHaveTextContent(/^화살표$/)
  })

  test('다른 도구일 때 도형을 누르면 도형 도구로 바뀐다', async () => {
    const props = setup({ tool: 'pen' })
    await userEvent.click(screen.getByRole('button', { name: '도형: 사각형' }))
    expect(props.onTool).toHaveBeenCalledWith('shape')
  })

  test('도형 도구일 때 다시 누르면 도형 종류를 고를 수 있다', async () => {
    const props = setup({ tool: 'shape', shape: 'rect' })
    await userEvent.click(screen.getByRole('button', { name: '도형: 사각형' }))
    const dialog = screen.getByRole('dialog', { name: '도형' })
    expect(dialog).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^곡선:/ }))
    expect(props.onShape).toHaveBeenCalledWith('curve')
    expect(screen.queryByRole('dialog', { name: '도형' })).not.toBeInTheDocument()
  })
})

describe('도구 막대 옮기기', () => {
  test('손잡이에서 화살표 키로 붙일 가장자리를 바꾼다', async () => {
    const onDock = vi.fn()
    setup({ dock: 'left', onDock })
    const grip = screen.getByRole('button', { name: '도구 막대 옮기기' })
    grip.focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(onDock).toHaveBeenLastCalledWith('right')
    await userEvent.keyboard('{ArrowUp}')
    expect(onDock).toHaveBeenLastCalledWith('top')
    await userEvent.keyboard('{ArrowDown}')
    expect(onDock).toHaveBeenLastCalledWith('bottom')
  })

  test('옮기기를 받지 않으면 손잡이가 없다', () => {
    setup()
    expect(screen.queryByRole('button', { name: '도구 막대 옮기기' })).not.toBeInTheDocument()
  })

  test('붙인 가장자리를 알린다(가로 막대 모양은 CSS가 고른다)', () => {
    setup({ dock: 'top', onDock: vi.fn() })
    expect(screen.getByRole('navigation', { name: '도구' })).toHaveAttribute('data-dock', 'top')
  })
})

describe('형광펜(펜 버튼 안)', () => {
  test('도구 막대에 형광펜 버튼은 따로 없다', () => {
    setup()
    expect(screen.queryByRole('button', { name: /^형광펜/ })).not.toBeInTheDocument()
  })

  test('펜 창에서 형광펜을 고르면 형광펜으로 바꾸고 창을 닫는다', async () => {
    const props = setup({ tool: 'pen' })
    await userEvent.click(screen.getByRole('button', { name: /^펜/ }))
    await userEvent.click(screen.getByRole('button', { name: /^형광펜/ }))
    expect(props.onTool).toHaveBeenCalledWith('highlighter')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('형광펜일 때 펜 버튼은 형광펜으로 보이고, 다시 누르면 창이 열려 형광펜이 골라져 있다', async () => {
    const props = setup({ tool: 'highlighter' })
    const pen = screen.getByRole('button', { name: '펜 (형광펜)' })
    expect(pen).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(pen)
    expect(props.onTool).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /^형광펜/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^볼펜/ })).toHaveAttribute('aria-pressed', 'false')
  })

  test('펜 종류를 고르면 형광펜에서 펜으로 돌아간다', async () => {
    const props = setup({ tool: 'highlighter' })
    await userEvent.click(screen.getByRole('button', { name: /^펜/ }))
    await userEvent.click(screen.getByRole('button', { name: /^연필/ }))
    expect(props.onBrush).toHaveBeenCalledWith('pencil')
    expect(props.onTool).toHaveBeenCalledWith('pen')
  })
})

describe('굵기(버튼 하나)', () => {
  test('굵기 버튼을 열어 기본 굵기를 고른다', async () => {
    const props = setup({ widthLevel: 1 })
    await userEvent.click(screen.getByRole('button', { name: '굵기: 보통' }))
    await userEvent.click(screen.getByRole('button', { name: /굵게/ }))
    expect(props.onWidth).toHaveBeenCalledWith(2)
  })

  test('굵기 창에서 px로 굵기를 넣는다(1~80으로 맞춘다)', async () => {
    const onCustomWidth = vi.fn()
    setup({ customWidth: null, onCustomWidth })
    await userEvent.click(screen.getByRole('button', { name: /^굵기:/ }))
    const input = screen.getByRole('spinbutton', { name: '굵기(px)' })
    await userEvent.clear(input)
    await userEvent.type(input, '18{Enter}')
    expect(onCustomWidth).toHaveBeenLastCalledWith(18)
    await userEvent.clear(input)
    await userEvent.type(input, '500{Enter}')
    expect(onCustomWidth).toHaveBeenLastCalledWith(80)
  })

  test('직접 정한 굵기가 있으면 버튼에 px가 보이고 기본 굵기는 골라져 보이지 않는다', async () => {
    setup({ widthLevel: 1, customWidth: 18, onCustomWidth: vi.fn() })
    await userEvent.click(screen.getByRole('button', { name: '굵기: 18px' }))
    expect(screen.getByRole('button', { name: /보통/ })).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('펜 전용 모드(손가락 설정)', () => {
  test('펜 창에서 자동·스크롤만·그리기를 고르면 알린다', async () => {
    const onPenOnly = vi.fn()
    setup({ tool: 'pen', penOnly: 'auto', onPenOnly })
    await userEvent.click(screen.getByRole('button', { name: /^펜/ }))
    expect(screen.getByRole('radio', { name: /^손가락 자동/ })).toBeChecked()
    await userEvent.click(screen.getByRole('radio', { name: /^손가락 스크롤만/ }))
    expect(onPenOnly).toHaveBeenCalledWith('on')
    await userEvent.click(screen.getByRole('radio', { name: /^손가락 그리기/ }))
    expect(onPenOnly).toHaveBeenCalledWith('off')
  })

  test('손가락 값의 보이는 글은 자동·스크롤만·그리기이고 켬·끔은 없다', async () => {
    setup({ tool: 'pen', penOnly: 'auto', onPenOnly: vi.fn() })
    await userEvent.click(screen.getByRole('button', { name: /^펜/ }))
    const group = screen.getByRole('radiogroup', { name: '손가락' })
    expect(within(group).getAllByRole('radio').map((r) => r.textContent)).toEqual(['자동', '스크롤만', '그리기'])
    expect(group).not.toHaveTextContent(/켬|끔/)
    expect(group.getAttribute('aria-label')).not.toMatch(/켬|끔/)
    for (const r of within(group).getAllByRole('radio')) expect(r.getAttribute('aria-label')).not.toMatch(/켬|끔/)
  })

  test('설정을 받지 않으면 보이지 않는다', async () => {
    setup({ tool: 'pen' })
    await userEvent.click(screen.getByRole('button', { name: /^펜/ }))
    expect(screen.queryByRole('radiogroup', { name: '손가락' })).not.toBeInTheDocument()
  })
})

describe('지우개 크기', () => {
  test('지우개를 들면 굵기 버튼이 지우개 크기가 되고, 단계를 고르면 알린다', async () => {
    const onEraserLevel = vi.fn()
    setup({ tool: 'eraser', eraserLevel: 1, eraserWidth: null, onEraserLevel, onEraserWidth: vi.fn() })
    expect(screen.queryByRole('button', { name: /^굵기:/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '지우개 크기: 보통' }))
    await userEvent.click(screen.getByRole('button', { name: /크게/ }))
    expect(onEraserLevel).toHaveBeenCalledWith(2)
  })

  test('지우개 크기를 px로 넣는다', async () => {
    const onEraserWidth = vi.fn()
    setup({ tool: 'eraser', eraserLevel: 1, eraserWidth: 30, onEraserLevel: vi.fn(), onEraserWidth })
    await userEvent.click(screen.getByRole('button', { name: '지우개 크기: 30px' }))
    const input = screen.getByRole('spinbutton', { name: '굵기(px)' })
    await userEvent.clear(input)
    await userEvent.type(input, '12{Enter}')
    expect(onEraserWidth).toHaveBeenLastCalledWith(12)
  })

  test('펜으로 돌아오면 굵기 버튼은 획 굵기다', () => {
    setup({ tool: 'pen', widthLevel: 0, eraserLevel: 2, onEraserLevel: vi.fn() })
    expect(screen.getByRole('button', { name: '굵기: 가늘게' })).toBeInTheDocument()
  })
})

describe('채색 붓', () => {
  const paintProps = { paintLevel: 1 as const, paintWidth: null, onPaintLevel: vi.fn(), onPaintWidth: vi.fn(), paintOpacity: 0.6, onPaintOpacity: vi.fn(), paintSoft: false, onPaintSoft: vi.fn() }

  test('채색 버튼을 누르면 채색 도구가 되고, 다시 누르면 불투명도·부드러움 창이 열린다', async () => {
    const props = setup({ tool: 'pen', ...paintProps })
    await userEvent.click(screen.getByRole('button', { name: '채색' }))
    expect(props.onTool).toHaveBeenCalledWith('paint')
  })

  test('채색 창에서 불투명도 단계·밀대·부드러운 가장자리를 바꾼다', async () => {
    const onPaintOpacity = vi.fn()
    const onPaintSoft = vi.fn()
    setup({ tool: 'paint', ...paintProps, onPaintOpacity, onPaintSoft })
    await userEvent.click(screen.getByRole('button', { name: '채색' }))
    expect(screen.getByRole('dialog', { name: '채색' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '보통' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: '진하게' }))
    expect(onPaintOpacity).toHaveBeenCalledWith(1)
    await userEvent.click(screen.getByRole('checkbox', { name: '부드러운 가장자리' }))
    expect(onPaintSoft).toHaveBeenCalledWith(true)
  })

  test('채색일 때 굵기 버튼은 채색 굵기(최대 200px)를 다룬다', async () => {
    const onPaintWidth = vi.fn()
    setup({ tool: 'paint', ...paintProps, paintWidth: 120, onPaintWidth })
    await userEvent.click(screen.getByRole('button', { name: '굵기: 120px' }))
    const input = screen.getByRole('spinbutton', { name: '굵기(px)' })
    await userEvent.clear(input)
    await userEvent.type(input, '500{Enter}')
    expect(onPaintWidth).toHaveBeenLastCalledWith(200)
  })

  test('채색 설정이 없으면 채색 버튼을 보이지 않는다', () => {
    setup({ tool: 'pen' })
    expect(screen.queryByRole('button', { name: '채색' })).not.toBeInTheDocument()
  })
})

describe('도형 채움', () => {
  test('도형 창에서 채움 단계를 고른다', async () => {
    const onShapeFill = vi.fn()
    setup({ tool: 'shape', shapeFill: 0, onShapeFill })
    await userEvent.click(screen.getByRole('button', { name: /^도형/ }))
    expect(screen.getByRole('button', { name: '없음' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: '보통' }))
    expect(onShapeFill).toHaveBeenCalledWith(0.6)
  })
})

describe('채색 팔레트·최근 색·스포이트', () => {
  test('잉크 창에 채색 팔레트와 최근 색이 보이고 고르면 잉크가 된다', async () => {
    const props = setup({ recentInks: ['#123456'], onEyedropper: vi.fn() })
    await userEvent.click(screen.getByRole('button', { name: /^잉크:/ }))
    await userEvent.click(screen.getByRole('button', { name: '민트' }))
    expect(props.onInk).toHaveBeenCalledWith('#A8E0CE')
    await userEvent.click(screen.getByRole('button', { name: /^잉크:/ }))
    await userEvent.click(screen.getByRole('button', { name: '최근 노트 색 #123456' }))
    expect(props.onInk).toHaveBeenCalledWith('#123456')
  })

  test('스포이트를 누르면 창이 닫히고 알린다', async () => {
    const onEyedropper = vi.fn()
    setup({ onEyedropper })
    await userEvent.click(screen.getByRole('button', { name: /^잉크:/ }))
    await userEvent.click(screen.getByRole('button', { name: /스포이트/ }))
    expect(onEyedropper).toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: '잉크' })).not.toBeInTheDocument()
  })
})

describe('선택·이동 설정(내가 그린 획만 고르기)', () => {
  test('선택 도구일 때 다시 누르면 창이 열리고, 체크를 바꾸면 알린다', async () => {
    const onSelectMine = vi.fn()
    setup({ tool: 'select', selectMine: false, onSelectMine })
    await userEvent.click(screen.getByRole('button', { name: /^선택·이동/ }))
    const box = screen.getByRole('checkbox', { name: '내가 그린 획만 고르기' })
    expect(box).not.toBeChecked()
    await userEvent.click(box)
    expect(onSelectMine).toHaveBeenCalledWith(true)
  })

  test('다른 도구일 때 누르면 선택 도구로 바꾼다', async () => {
    const props = setup({ tool: 'pen', selectMine: false, onSelectMine: vi.fn() })
    await userEvent.click(screen.getByRole('button', { name: /^선택·이동/ }))
    expect(props.onTool).toHaveBeenCalledWith('select')
    expect(screen.queryByRole('checkbox', { name: '내가 그린 획만 고르기' })).not.toBeInTheDocument()
  })

  test('고르는 모양을 상자·올가미 중에 고르면 알린다', async () => {
    const onSelectLasso = vi.fn()
    setup({ tool: 'select', onSelectMine: vi.fn(), selectLasso: false, onSelectLasso })
    await userEvent.click(screen.getByRole('button', { name: /^선택·이동/ }))
    expect(screen.getByRole('radio', { name: /^상자/ })).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(screen.getByRole('radio', { name: /^올가미/ }))
    expect(onSelectLasso).toHaveBeenCalledWith(true)
  })

  test('설정을 받지 않으면 창이 없다', async () => {
    setup({ tool: 'select' })
    await userEvent.click(screen.getByRole('button', { name: /^선택·이동/ }))
    expect(screen.queryByRole('checkbox', { name: '내가 그린 획만 고르기' })).not.toBeInTheDocument()
  })
})

describe('사진 패널', () => {
  test('사진 저장소가 없으면(photoPanel 없음) 버튼을 보이지 않는다', () => {
    setup()
    expect(screen.queryByRole('button', { name: '사진' })).not.toBeInTheDocument()
  })

  test('누르면 사진 패널이 열린다', async () => {
    setup({ photoPanel: <p>사진 목록</p> })
    await userEvent.click(screen.getByRole('button', { name: '사진' }))
    expect(screen.getByRole('dialog', { name: '사진' })).toBeInTheDocument()
    expect(screen.getByText('사진 목록')).toBeInTheDocument()
  })
})

describe('지우개 창: 방식·거르기·이 장 모두 지우기(#95)', () => {
  test('방식과 거르기를 고르면 알리고, 모두 지우기는 창을 닫고 부른 쪽에 묻게 한다', async () => {
    const onEraserMode = vi.fn()
    const onEraseFilter = vi.fn()
    const onClearPage = vi.fn()
    setup({ tool: 'eraser', eraserLevel: 1, onEraserLevel: vi.fn(), eraserMode: 'range', onEraserMode, eraseFilter: 'all', onEraseFilter, onClearPage })
    await userEvent.click(screen.getByRole('button', { name: '지우개 크기: 보통' }))
    expect(screen.getByRole('radio', { name: /^범위/ })).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(screen.getByRole('radio', { name: /^올가미/ }))
    expect(onEraserMode).toHaveBeenCalledWith('lasso')
    await userEvent.click(screen.getByRole('radio', { name: '형광펜만' }))
    expect(onEraseFilter).toHaveBeenCalledWith('highlighter')
    await userEvent.click(screen.getByRole('button', { name: '이 장 모두 지우기' }))
    expect(onClearPage).toHaveBeenCalled()
    expect(screen.queryByRole('radiogroup', { name: '지우는 방식' })).toBeNull()
  })

  test('올가미는 크기를 쓰지 않아 크기 단계를 감춘다', async () => {
    setup({ tool: 'eraser', eraserLevel: 1, onEraserLevel: vi.fn(), eraserMode: 'lasso', onEraserMode: vi.fn() })
    await userEvent.click(screen.getByRole('button', { name: '지우개 크기: 보통' }))
    expect(screen.queryByRole('button', { name: /크게/ })).toBeNull()
  })
})

test.each(['되돌리기', '다시하기'])('할 것이 없어진 ‘%s’는 초점을 지키고 누름을 무시한다', async (name) => {
  const props = setup()
  const button = screen.getByRole('button', { name })
  expect(button).not.toBeDisabled()
  expect(button).toHaveAttribute('aria-disabled', 'true')
  await userEvent.click(button)
  expect(button).toHaveFocus()
  expect(props.onUndo).not.toHaveBeenCalled()
  expect(props.onRedo).not.toHaveBeenCalled()
})

test('노트 색을 더하는 동안 단추는 초점을 지키고, 더해져 창이 닫히면 잉크 버튼으로 돌아간다', async () => {
  let finish = () => {}
  const props = setup({ onAddColor: vi.fn(() => new Promise<void>((resolve) => (finish = resolve))) })
  const ink = screen.getByRole('button', { name: /^잉크:/ })
  await userEvent.click(ink)
  await userEvent.click(screen.getByRole('button', { name: '+ 새 색 만들기' }))
  const add = screen.getByRole('button', { name: '이 색 더하기' })
  await userEvent.click(add)
  expect(add).not.toBeDisabled()
  expect(add).toHaveAttribute('aria-disabled', 'true')
  expect(add).toHaveFocus()
  await userEvent.click(add)
  expect(props.onAddColor).toHaveBeenCalledTimes(1)
  await act(async () => finish())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(document.activeElement).not.toBe(document.body)
  expect(ink).toHaveFocus()
})

test('키보드로 글꼴을 고르면 초점이 글꼴 단추로 돌아간다', async () => {
  setup({ showFont: true })
  const button = screen.getByRole('button', { name: /^글꼴:/ })
  await userEvent.click(button)
  within(screen.getByRole('group', { name: '글꼴' })).getAllByRole('button')[1].focus()
  await userEvent.keyboard('{Enter}')
  expect(screen.queryByRole('group', { name: '글꼴' })).not.toBeInTheDocument()
  expect(document.activeElement).not.toBe(document.body)
  expect(button).toHaveFocus()
})

test.each(['단추', '목록'])('글꼴 목록은 %s에 초점이 있을 때 Escape로 닫고 초점을 글꼴 단추에 둔다', async (where) => {
  setup({ showFont: true })
  const button = screen.getByRole('button', { name: /^글꼴:/ })
  button.focus()
  await userEvent.keyboard('{Enter}')
  if (where === '목록') await userEvent.tab()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('group', { name: '글꼴' })).not.toBeInTheDocument()
  expect(button).toHaveFocus()
})

test('글꼴 목록 안의 Tab 이동에는 열려 있고, 밖으로 나가면 닫는다', async () => {
  setup({ showFont: true })
  screen.getByRole('button', { name: /^글꼴:/ }).focus()
  await userEvent.keyboard('{Enter}')
  const options = within(screen.getByRole('group', { name: '글꼴' })).getAllByRole('button')
  for (const option of options) {
    await userEvent.tab()
    expect(option).toHaveFocus()
  }
  await userEvent.tab()
  expect(screen.queryByRole('group', { name: '글꼴' })).not.toBeInTheDocument()
})

test('편집기에 초점이 있으면 열린 글꼴 목록만 Escape를 가로채 닫고 초점은 옮기지 않는다', async () => {
  setup({ showFont: true })
  const editor = document.body.appendChild(document.createElement('textarea'))
  const behind = vi.fn()
  window.addEventListener('keydown', behind)
  editor.focus()
  // 마우스로 열면 초점이 편집기에 남는다(keepFocus)
  fireEvent.click(screen.getByRole('button', { name: /^글꼴:/ }))
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('group', { name: '글꼴' })).not.toBeInTheDocument()
  expect(editor).toHaveFocus()
  expect(behind).not.toHaveBeenCalled()
  await userEvent.keyboard('{Escape}')
  expect(behind).toHaveBeenCalledTimes(1)
  window.removeEventListener('keydown', behind)
  editor.remove()
})

describe('폰 폭의 글꼴 목록(#287)', () => {
  const openByKeyboard = async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === PHONE_QUERY }))
    const props = setup({ showFont: true })
    const button = screen.getByRole('button', { name: /^글꼴:/ })
    button.focus()
    await userEvent.keyboard('{Enter}')
    const menu = screen.getByRole('group', { name: '글꼴' })
    return { props, button, menu, options: within(menu).getAllByRole('button') }
  }
  afterEach(() => vi.unstubAllGlobals())

  test('잘리지 않게 body에 붙이고, 목록 안을 눌러도 닫지 않으며 고를 수 있다', async () => {
    const { props, menu, options } = await openByKeyboard()
    expect(menu.parentElement).toBe(document.body)
    fireEvent.pointerDown(menu)
    expect(menu).toBeInTheDocument()
    await userEvent.click(options[1])
    expect(props.onFont).toHaveBeenCalledTimes(1)
    expect(menu).not.toBeInTheDocument()
  })

  test('Tab은 단추에서 목록으로 이어지고, 목록 끝에서 나가면 닫는다', async () => {
    const { button, menu, options } = await openByKeyboard()
    for (const option of options) {
      await userEvent.tab()
      expect(option).toHaveFocus()
    }
    await userEvent.tab({ shift: true })
    expect(options.at(-2)).toHaveFocus()
    options[0].focus()
    await userEvent.tab({ shift: true })
    expect(button).toHaveFocus()
    expect(menu).toBeInTheDocument()
    options.at(-1)!.focus()
    await userEvent.tab()
    expect(menu).not.toBeInTheDocument()
    expect(document.activeElement).not.toBe(document.body)
  })

  test('목록에 초점이 있을 때 Escape로 닫고 초점을 글꼴 단추에 둔다', async () => {
    const { button, menu, options } = await openByKeyboard()
    options[1].focus()
    await userEvent.keyboard('{Escape}')
    expect(menu).not.toBeInTheDocument()
    expect(button).toHaveFocus()
  })
})

test('도구 단추는 아이콘 아래 이름을 보이고, 읽는 이름은 그대로다 (#430-9)', () => {
  setup({ tool: 'select', brush: 'brushpen' })
  const caption = (name: string) => screen.getByRole('button', { name }).querySelector('.tool-label')
  expect(caption('펜 (붓펜)')).toHaveTextContent('펜')
  expect(caption('선택·이동')).toHaveTextContent('선택·이동')
  expect(caption('되돌리기')).toHaveTextContent('되돌리기')
  expect(caption('선택·이동')).toHaveAttribute('aria-hidden', 'true')
})

// 키보드 없는 터치 기기에는 Shift 안내를 보이지 않는다(#443-25)
test('도구 창은 사용법 문장 없이 값만 보이고, 설명은 툴팁이다(#450)', async () => {
  setup({ tool: 'select', onSelectMine: vi.fn() })
  await userEvent.click(screen.getByRole('button', { name: /^선택·이동/ }))
  expect(screen.getByRole('dialog', { name: '선택·이동' })).toHaveTextContent(/^선택·이동내가 그린 획만 고르기$/)
})

describe('터치만 있는 기기의 도구 설명(#443-25)', () => {
  afterEach(() => vi.unstubAllGlobals())

  test.each([
    ['터치', true],
    ['마우스', false],
  ])('%s: 도형 목록', (_, touch) => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: touch && query === TOUCH_ONLY_QUERY }))
    render(<ShapePicker shape="rect" onShape={() => {}} />)
    const rect = screen.getByRole('button', { name: /^사각형/ })
    expect(rect).toHaveAccessibleName(touch ? '사각형' : '사각형: Shift로 정사각형')
    expect(rect.textContent?.includes('Shift')).toBe(!touch)
  })
})

test('「글씨」 도구에서는 글에 아무 일도 하지 않는 굵기 단추를 두지 않는다(#452-22)', () => {
  setup({ tool: 'text' })
  expect(screen.queryByRole('button', { name: /^굵기:/ })).toBeNull()
  expect(screen.getByRole('button', { name: /^잉크:/ })).toBeInTheDocument()
})
