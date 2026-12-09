import { act, renderHook, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError } from '../api/client'
import { DEFAULT_PAPER } from '../page/paper'
import { PaperButton } from './PaperButton'
import { OFFLINE_REASON, usePaperImage, type PaperImageControl } from './usePaperImage'

vi.mock('../page/paperImage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../page/paperImage')>()),
  shrinkPaperImage: vi.fn(),
  uploadPaperImage: vi.fn(),
  deletePaperImage: vi.fn(),
}))

import { deletePaperImage, PaperImageUnreadable, shrinkPaperImage, uploadPaperImage } from '../page/paperImage'

const shrink = vi.mocked(shrinkPaperImage)
const upload = vi.mocked(uploadPaperImage)
const remove = vi.mocked(deletePaperImage)
const file = () => new File([new Uint8Array(4)], 'bg.png', { type: 'image/png' })
const shrunk = { data: new Uint8Array(2), mime: 'image/webp', width: 10, height: 10 }
const IMG = 'e5'.repeat(16)

/** 시험이 직접 풀어 주는 요청 */
function pending<T = unknown>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  vi.resetAllMocks()
})

function setup(connected = true) {
  const accept = vi.fn()
  const show = vi.fn()
  const hook = renderHook(({ connected }) => usePaperImage({ noteId: 'n1', accept, connected, show }), { initialProps: { connected } })
  return { ...hook, accept, show }
}

describe('내지 이미지 올리기·지우기 흐름', () => {
  test('올리는 동안은 진행 중이고 응답을 받은 뒤에야 종이를 바꾼다(낙관 표시 없음)', async () => {
    const req = pending()
    shrink.mockResolvedValue(shrunk)
    upload.mockReturnValue(req.promise)
    const { result, accept, show } = setup()
    act(() => result.current.upload(file()))
    await waitFor(() => expect(upload).toHaveBeenCalledWith('n1', shrunk.data, 'image/webp'))
    expect(result.current.busy).toBe('upload')
    expect(result.current.blocked).toBe('이미지를 올리는 중이에요')
    expect(accept).not.toHaveBeenCalled()
    await act(async () => req.resolve({ pattern: 'lined', margin: true, color: 'white', image: IMG, rev: 3 }))
    expect(accept).toHaveBeenCalledWith({ pattern: 'lined', margin: true, color: 'white', image: IMG, rev: 3 })
    expect(show).toHaveBeenCalledWith('내지 이미지를 올렸어요')
    expect(result.current.busy).toBeNull()
  })

  test('지우기도 응답을 받은 뒤에 종이를 바꾼다', async () => {
    const req = pending()
    remove.mockReturnValue(req.promise)
    const { result, accept, show } = setup()
    act(() => result.current.remove())
    expect(result.current.busy).toBe('remove')
    expect(accept).not.toHaveBeenCalled()
    await act(async () => req.resolve({ pattern: 'lined', margin: true, color: 'white', rev: 4 }))
    expect(accept).toHaveBeenCalledTimes(1)
    expect(show).toHaveBeenCalledWith('내지 이미지를 지웠어요')
  })

  test('서버가 거절하면 그 이유를 알리고 종이는 그대로다(저장소 미설정 503 포함)', async () => {
    shrink.mockResolvedValue(shrunk)
    upload.mockRejectedValue(new ApiError(503, 'photos_off', '지금은 내지 이미지를 올릴 수 없어요.'))
    const { result, accept, show } = setup()
    await act(async () => result.current.upload(file()))
    await waitFor(() => expect(show).toHaveBeenCalledWith('지금은 내지 이미지를 올릴 수 없어요.'))
    expect(accept).not.toHaveBeenCalled()
    expect(result.current.busy).toBeNull()
  })

  test('그림이 아닌 파일은 올리지 않고 이유를 알린다', async () => {
    shrink.mockRejectedValue(new DOMException('decode', 'InvalidStateError'))
    const { result, accept, show } = setup()
    await act(async () => result.current.upload(file()))
    await waitFor(() => expect(show).toHaveBeenCalledWith('이미지를 열지 못했어요. PNG 이미지로 해 주세요.'))
    expect(upload).not.toHaveBeenCalled()
    expect(accept).not.toHaveBeenCalled()
  })

  test('그림을 못 다루는 환경이면 줄이지 못했다고 알린다', async () => {
    shrink.mockRejectedValue(new PaperImageUnreadable())
    const { result, show } = setup()
    await act(async () => result.current.upload(file()))
    await waitFor(() => expect(show).toHaveBeenCalledWith('이미지를 줄이지 못했어요. 다른 이미지로 해 주세요.'))
  })

  test('망 오류는 연결 탓으로 알린다', async () => {
    shrink.mockResolvedValue(shrunk)
    upload.mockRejectedValue(new TypeError('Failed to fetch'))
    const { result, accept, show } = setup()
    await act(async () => result.current.upload(file()))
    await waitFor(() => expect(show).toHaveBeenCalledWith(expect.stringContaining('연결이 불안정해')))
    expect(accept).not.toHaveBeenCalled()
  })

  test('요청을 낸 뒤 연결이 끊기면 응답을 기다리지 않고 실패로 본다(늦게 온 응답도 받지 않는다)', async () => {
    const req = pending()
    shrink.mockResolvedValue(shrunk)
    upload.mockReturnValue(req.promise)
    const { result, rerender, accept, show } = setup()
    act(() => result.current.upload(file()))
    await waitFor(() => expect(upload).toHaveBeenCalled())
    rerender({ connected: false })
    await waitFor(() => expect(show).toHaveBeenCalledWith(expect.stringContaining('연결이 끊겨 내지 이미지를 올리지 못했어요')))
    expect(result.current.busy).toBeNull()
    await act(async () => req.resolve({ rev: 9, image: IMG }))
    expect(accept).not.toHaveBeenCalled()
  })

  test('연결이 끊긴 동안은 쓸 수 없고 이유를 알린다', () => {
    const { result } = setup(false)
    expect(result.current.blocked).toBe(OFFLINE_REASON)
  })

  test('하나가 도는 동안 또 누르면 겹쳐 올리지 않는다', async () => {
    const req = pending()
    shrink.mockResolvedValue(shrunk)
    upload.mockReturnValue(req.promise)
    const { result } = setup()
    act(() => {
      result.current.upload(file())
      result.current.upload(file())
    })
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1))
    await act(async () => req.resolve({ rev: 1 }))
  })
})

describe('종이 창의 내지 이미지 칸', () => {
  const control = (over: Partial<PaperImageControl> = {}): PaperImageControl => ({ busy: null, blocked: null, upload: vi.fn(), remove: vi.fn(), ...over })

  test('control이 없으면 이 칸이 없다', async () => {
    render(<PaperButton paper={DEFAULT_PAPER} onChange={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: '종이' }))
    expect(screen.queryByText('내지 이미지')).not.toBeInTheDocument()
  })

  test('이미지가 없으면 올리기만, 고른 png를 올리기로 넘긴다', async () => {
    const c = control()
    render(<PaperButton paper={DEFAULT_PAPER} onChange={() => {}} image={c} />)
    await userEvent.click(screen.getByRole('button', { name: '종이' }))
    expect(screen.queryByRole('button', { name: '지우기' })).not.toBeInTheDocument()
    const input = document.querySelector<HTMLInputElement>('.paper-image input[type=file]')!
    expect(input.accept).toBe('image/png')
    const png = file()
    await userEvent.upload(input, png)
    expect(c.upload).toHaveBeenCalledWith(png)
    expect(screen.getByRole('button', { name: '이미지 올리기' })).toBeEnabled()
  })

  test('이미지가 있으면 바꾸기와 지우기가 보인다', async () => {
    const c = control()
    render(<PaperButton paper={{ ...DEFAULT_PAPER, image: IMG }} onChange={() => {}} image={c} />)
    await userEvent.click(screen.getByRole('button', { name: '종이' }))
    expect(screen.getByRole('button', { name: '이미지 바꾸기' })).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: '지우기' }))
    expect(c.remove).toHaveBeenCalledTimes(1)
  })

  test('올리는 동안은 진행 표시를 하고 버튼을 쓸 수 없다', async () => {
    render(<PaperButton paper={{ ...DEFAULT_PAPER, image: IMG }} onChange={() => {}} image={control({ busy: 'upload', blocked: '이미지를 올리는 중이에요' })} />)
    await userEvent.click(screen.getByRole('button', { name: '종이' }))
    expect(screen.getByRole('button', { name: '올리는 중…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '지우기' })).toBeDisabled()
    expect(document.querySelector('.paper-image')).toHaveAttribute('aria-busy', 'true')
  })

  test('연결이 끊기면 버튼을 쓸 수 없고 까닭이 툴팁으로 나온다', async () => {
    render(<PaperButton paper={{ ...DEFAULT_PAPER, image: IMG }} onChange={() => {}} image={control({ blocked: OFFLINE_REASON })} />)
    await userEvent.click(screen.getByRole('button', { name: '종이' }))
    const up = screen.getByRole('button', { name: '이미지 바꾸기' })
    expect(up).toBeDisabled()
    expect(up.parentElement).toHaveAttribute('title', OFFLINE_REASON)
    expect(screen.getByRole('button', { name: '지우기' })).toBeDisabled()
  })
})
