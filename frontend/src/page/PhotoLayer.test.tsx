import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import * as Y from 'yjs'
import { PAGE_HEIGHT, PAGE_WIDTH } from './geometry'
import { handleSpots } from './handleSpots'
import { PhotoControls, PhotoImages } from './PhotoLayer'
import { addPhoto, deletePhoto, readPhotos, type Photo } from './photos'
import { useUndo } from './useUndo'

const ORIGIN = 'me'

function photo(id: string, createdAt: number, over: Partial<Photo> = {}): Photo {
  return { id, src: `src-${id}`, x: 100, y: 100, width: 300, height: 200, author: '졸린 수달', createdAt, ...over }
}

function setup(...photos: Photo[]) {
  const doc = new Y.Doc()
  for (const p of photos) addPhoto(doc, p)
  const { result } = renderHook(() => useUndo(doc, ORIGIN))
  render(<PhotoControls doc={doc} scale={1} origin={ORIGIN} onPreview={() => {}} inStep={result.current.inStep} />)
  const at = (id: string) => {
    const { x, y, width, height } = readPhotos(doc).find((p) => p.id === id)!
    return { x, y, width, height }
  }
  const press = (name: string, key: string, init: KeyboardEventInit = {}) => {
    let passed = true
    act(() => {
      passed = fireEvent.keyDown(screen.getByRole('button', { name }), { key, ...init })
    })
    return passed
  }
  const undo = () => act(() => void result.current.undo())
  return { doc, at, press, undo }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

test('손잡이 이름에 넣은 순서의 사진 번호가 들어간다(겹치는 순서와 상관없이)', () => {
  setup(photo('a', 1, { order: 1 }), photo('b', 2, { order: 0 }))
  const names = screen.getAllByRole('button').map((el) => el.getAttribute('aria-label'))
  expect(names).toEqual(['사진 2 옮기기', '사진 2 빼기', '사진 2 크기 조절', '사진 1 옮기기', '사진 1 빼기', '사진 1 크기 조절'])
})

test('옮기기 손잡이의 화살표는 그 사진만 한 걸음, Shift는 큰 걸음 옮기고 화면으로 새지 않는다', () => {
  const { at, press } = setup(photo('a', 1), photo('b', 2))
  expect(press('사진 2 옮기기', 'ArrowRight')).toBe(false)
  press('사진 2 옮기기', 'ArrowDown')
  expect(at('b')).toEqual({ x: 108, y: 132, width: 300, height: 200 })
  press('사진 2 옮기기', 'ArrowLeft', { shiftKey: true })
  press('사진 2 옮기기', 'ArrowUp', { shiftKey: true })
  expect(at('b')).toEqual({ x: 76, y: 4, width: 300, height: 200 })
  expect(at('a')).toEqual({ x: 100, y: 100, width: 300, height: 200 })
})

test('화살표가 아닌 키와 Ctrl·Alt·Meta를 함께 누른 화살표는 그대로 둔다', () => {
  const { at, press } = setup(photo('a', 1))
  expect(press('사진 1 옮기기', 'a')).toBe(true)
  for (const mod of ['ctrlKey', 'altKey', 'metaKey']) expect(press('사진 1 옮기기', 'ArrowRight', { [mod]: true })).toBe(true)
  expect(at('a')).toEqual({ x: 100, y: 100, width: 300, height: 200 })
})

test('화살표로 옮겨도 종이 밖으로 나가지 않는다', () => {
  const { at, press } = setup(photo('a', 1, { x: 3, y: PAGE_HEIGHT - 203 }))
  press('사진 1 옮기기', 'ArrowLeft', { shiftKey: true })
  press('사진 1 옮기기', 'ArrowDown', { shiftKey: true })
  expect(at('a')).toMatchObject({ x: 0, y: PAGE_HEIGHT - 200 })
})

test('크기 손잡이의 화살표는 비율을 지키며 키우고 줄이고, 종이를 넘지 않는다', () => {
  const { at, press } = setup(photo('a', 1, { x: PAGE_WIDTH - 320 }))
  press('사진 1 크기 조절', 'ArrowRight')
  expect(at('a')).toMatchObject({ width: 308, height: 205 })
  press('사진 1 크기 조절', 'ArrowLeft')
  expect(at('a')).toMatchObject({ width: 300, height: 200 })
  press('사진 1 크기 조절', 'ArrowDown', { shiftKey: true })
  expect(at('a')).toMatchObject({ width: 320 })
  press('사진 1 크기 조절', 'ArrowUp')
  expect(at('a')).toMatchObject({ width: 312 })
})

test('천천히 이어 누른 화살표도 되돌리기 한 번에 처음 자리로 가고, 앞의 작업과 섞이지 않는다', () => {
  const { doc, at, press, undo } = setup(photo('a', 1))
  act(() => addPhoto(doc, photo('b', 2), ORIGIN))
  press('사진 1 옮기기', 'ArrowRight')
  vi.advanceTimersByTime(2000)
  press('사진 1 옮기기', 'ArrowRight')
  undo()
  expect(at('a')).toMatchObject({ x: 100 })
  expect(readPhotos(doc)).toHaveLength(2)
})

test('손잡이를 떠났다 돌아오거나 되돌린 뒤의 화살표는 새 단계다', () => {
  const { doc, at, press, undo } = setup(photo('a', 1), photo('b', 2))
  act(() => deletePhoto(doc, 'b', ORIGIN))
  press('사진 1 옮기기', 'ArrowRight')
  act(() => void fireEvent.blur(screen.getByRole('button', { name: '사진 1 옮기기' })))
  press('사진 1 옮기기', 'ArrowRight')
  undo()
  expect(at('a')).toMatchObject({ x: 108 })
  press('사진 1 옮기기', 'ArrowRight')
  undo()
  expect(at('a')).toMatchObject({ x: 108 })
  undo()
  expect(at('a')).toMatchObject({ x: 100 })
  expect(readPhotos(doc)).toHaveLength(1)
})

test('화살표 바로 뒤의 다른 작업은 따로 되돌린다', () => {
  const { doc, at, press, undo } = setup(photo('a', 1))
  press('사진 1 옮기기', 'ArrowRight')
  act(() => addPhoto(doc, photo('b', 2), ORIGIN))
  undo()
  expect(readPhotos(doc)).toHaveLength(1)
  expect(at('a')).toMatchObject({ x: 108 })
})

test('화살표를 놓을 때 한 번 옮긴 위치와 바뀐 크기를 알린다(#434-22)', () => {
  const { press } = setup(photo('a', 1))
  const release = (name: string, key: string) => fireEvent.keyUp(screen.getByRole('button', { name }), { key })
  const said = screen.getByRole('status')
  press('사진 1 옮기기', 'ArrowRight')
  press('사진 1 옮기기', 'ArrowRight', { repeat: true })
  expect(said.textContent).toBe('')
  release('사진 1 옮기기', 'ArrowRight')
  expect(said).toHaveTextContent('사진 1 위치 116,100')
  press('사진 1 크기 조절', 'ArrowRight')
  release('사진 1 크기 조절', 'ArrowRight')
  expect(said).toHaveTextContent(`사진 1 크기 ${Math.round((308 / PAGE_WIDTH) * 100)}%`)
})

describe('받지 못한 사진', () => {
  test('원본을 못 받으면 깨진 그림 대신 숨기고, 받으면 다시 보인다', () => {
    const doc = new Y.Doc()
    addPhoto(doc, photo('a', 1))
    const { container } = render(<PhotoImages doc={doc} base="/api/notes/n1/photos" />)
    const img = container.querySelector('img')!
    expect(img).not.toHaveAttribute('data-broken')
    fireEvent.error(img)
    expect(img).toHaveAttribute('data-broken')
    expect(screen.getByRole('img', { name: '사진을 잠시 못 불러와요' })).toHaveTextContent('사진을 잠시 못 불러와요')
    fireEvent.load(img)
    expect(img).not.toHaveAttribute('data-broken')
    expect(screen.queryByRole('img', { name: '사진을 잠시 못 불러와요' })).toBeNull()
  })
})

describe('작은 상자의 손잡이 자리(#425-11)', () => {
  const SIZES = { grip: [28, 36], remove: [32, 32], handle: [22, 22] } as const
  const boxes = (spots: NonNullable<ReturnType<typeof handleSpots>>) =>
    (['grip', 'remove', 'handle'] as const).map((k) => ({
      left: spots[k].left,
      top: spots[k].top,
      right: spots[k].left + SIZES[k][0],
      bottom: spots[k].top + SIZES[k][1],
    }))
  const overlap = (a: ReturnType<typeof boxes>[number], b: ReturnType<typeof boxes>[number]) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

  // #443-18 큰 사진도 종이 안에 바깥 자리가 있으면 손잡이가 사진을 덮지 않는다
  test.each([
    ['가운데', { x: 100, y: 100, width: 300, height: 200 }],
    ['장 너비를 다 채움', { x: 0, y: 300, width: PAGE_WIDTH, height: 400 }],
    ['위아래를 다 채우고 옆이 빔', { x: 200, y: 0, width: 400, height: PAGE_HEIGHT }],
    ['위아래를 다 채우고 왼쪽만 빔', { x: PAGE_WIDTH - 400, y: 0, width: 400, height: PAGE_HEIGHT }],
    ['위아래를 다 채우고 오른쪽만 빔', { x: 0, y: 0, width: 400, height: PAGE_HEIGHT }],
  ])('큰 상자(%s)도 손잡이는 상자 밖, 장 안이다', (_, r) => {
    const all = boxes(handleSpots(r, 1)!)
    const photoBox = { left: 0, top: 0, right: r.width, bottom: r.height }
    for (const [i, a] of all.entries()) {
      expect(overlap(a, photoBox)).toBe(false)
      expect(r.x + a.left).toBeGreaterThanOrEqual(0)
      expect(r.y + a.top).toBeGreaterThanOrEqual(0)
      expect(r.x + a.right).toBeLessThanOrEqual(PAGE_WIDTH)
      expect(r.y + a.bottom).toBeLessThanOrEqual(PAGE_HEIGHT)
      for (const b of all.slice(i + 1)) expect(overlap(a, b)).toBe(false)
    }
  })

  test('종이 안에 바깥 자리가 없으면 상자 안 귀퉁이(CSS)를 쓴다', () => {
    expect(handleSpots({ x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT }, 1)).toBeNull()
  })

  test('작은 상자는 손잡이가 상자를 덮지 않고 서로도 겹치지 않는다', () => {
    const [width, height, scale] = [100, 70, 0.25]
    const all = boxes(handleSpots({ x: 600, y: 600, width, height }, scale)!)
    const photoBox = { left: 0, top: 0, right: width * scale, bottom: height * scale }
    for (const [i, a] of all.entries()) {
      expect(overlap(a, photoBox)).toBe(false)
      for (const b of all.slice(i + 1)) expect(overlap(a, b)).toBe(false)
    }
  })

  test.each([
    [0, 0],
    [PAGE_WIDTH - 100, 0],
    [0, PAGE_HEIGHT - 70],
    [PAGE_WIDTH - 100, PAGE_HEIGHT - 70],
  ])('장 귀퉁이(%i, %i)에서도 손잡이가 장 안에 있고 상자도 서로도 덮지 않는다', (x, y) => {
    const scale = 0.25
    const all = boxes(handleSpots({ x, y, width: 100, height: 70 }, scale)!)
    const photoBox = { left: 0, top: 0, right: 100 * scale, bottom: 70 * scale }
    for (const [i, a] of all.entries()) {
      expect(overlap(a, photoBox)).toBe(false)
      expect(x * scale + a.left).toBeGreaterThanOrEqual(0)
      expect(y * scale + a.top).toBeGreaterThanOrEqual(0)
      expect(x * scale + a.right).toBeLessThanOrEqual(PAGE_WIDTH * scale)
      expect(y * scale + a.bottom).toBeLessThanOrEqual(PAGE_HEIGHT * scale)
      for (const b of all.slice(i + 1)) expect(overlap(a, b)).toBe(false)
    }
  })
})
