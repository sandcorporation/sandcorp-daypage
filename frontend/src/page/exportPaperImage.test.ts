// @vitest-environment node
import * as Y from 'yjs'
import { createPageDoc } from './doc'
import { renderBookPage } from './exportPdf'
import { renderPageCanvas, renderPagePng } from './exportPng'
import { PAGE_HEIGHT, PAGE_WIDTH } from './geometry'
import type { Paper } from './paper'
import { coverCrop, PaperImageLoadError } from './paperImage'

const calls: string[] = []
const draws: unknown[][] = []

vi.mock('./render', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./render')>()),
  paintPaper: () => calls.push('paper'),
  paintColorStrokes: () => calls.push('color'),
  paintLayers: () => calls.push('ink'),
}))

const IMAGE = 'a'.repeat(32)
const BASE = '/api/notes/n1/paper-image'
const plain: Paper = { pattern: 'lined', margin: true, color: 'white' }
const withImage: Paper = { ...plain, image: IMAGE }

/** 부르는 것을 기록하는 2D 맥락. measureText만 값을 돌려준다 */
function fakeContext() {
  return new Proxy(
    {},
    {
      get: (_t, name: string) => {
        if (name === 'measureText') return () => ({ width: 10 })
        if (name === 'drawImage')
          return (...args: unknown[]) => {
            calls.push('draw')
            draws.push(args)
          }
        return () => {}
      },
      set: () => true,
    },
  )
}

const closed = vi.fn()
let bitmap: { width: number; height: number; close: () => void }

beforeEach(() => {
  calls.length = 0
  draws.length = 0
  closed.mockClear()
  bitmap = { width: 800, height: 800, close: closed }
  vi.stubGlobal('document', {
    fonts: { ready: Promise.resolve() },
    createElement: () => ({ width: 0, height: 0, getContext: fakeContext, toBlob: (done: (b: Blob) => void) => done(new Blob(['png'])) }),
  })
  vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap))
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(new Blob(['x']), { status: 200 })),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe('내지 이미지가 내보내기 그림에 들어간다', () => {
  test('종이 색·무늬 바로 뒤, 채색·잉크보다 먼저 같은 출처 주소로 받아 장 전체를 덮어 그린다', async () => {
    await renderPageCanvas(createPageDoc('2026-12-01'), 1, withImage, undefined, BASE)
    expect(fetch).toHaveBeenCalledWith(`${BASE}/${IMAGE}`, { credentials: 'same-origin' })
    expect(calls).toEqual(['paper', 'draw', 'color', 'ink'])
    const [image, sx, sy, sw, sh, dx, dy, dw, dh] = draws[0]
    expect(image).toBe(bitmap)
    expect([dx, dy, dw, dh]).toEqual([0, 0, PAGE_WIDTH, PAGE_HEIGHT])
    expect({ sx, sy, sw, sh }).toEqual(coverCrop(800, 800, PAGE_WIDTH, PAGE_HEIGHT))
    expect(closed).toHaveBeenCalledOnce()
  })

  test('PNG 저장(renderPagePng)도 같은 그림을 쓴다', async () => {
    const blob = await renderPagePng(createPageDoc('2026-12-01'), 1, withImage, undefined, undefined, BASE)
    expect(blob.size).toBeGreaterThan(0)
    expect(fetch).toHaveBeenCalledOnce()
    expect(calls.slice(0, 2)).toEqual(['paper', 'draw'])
  })

  test('책(PDF)의 장 하나도 봉인된 장이 가진 이미지를 그린다', async () => {
    const page = { key: '2026-12-01', date: '2026-12-01', seq: 1, openedAt: '2026-11-30T15:00:00Z', closedAt: '2026-12-01T15:00:00Z', paper: withImage }
    await renderBookPage(createPageDoc('2026-12-01'), page, 0, 1, 1, undefined, BASE)
    expect(fetch).toHaveBeenCalledWith(`${BASE}/${IMAGE}`, { credentials: 'same-origin' })
    expect(draws.some((args) => args[0] === bitmap && args.length === 9)).toBe(true)
  })

  test('이미지가 없는 종이는 받지도 그리지도 않아 지금과 같다', async () => {
    await renderPageCanvas(createPageDoc('2026-12-01'), 1, plain, undefined, BASE)
    expect(fetch).not.toHaveBeenCalled()
    expect(calls).toEqual(['paper', 'color', 'ink'])
  })

  test('이미지가 있는데 주소 앞부분을 안 주면 호출 실수라 이미지 없이 만들지 않고 멈춘다', async () => {
    await expect(renderPageCanvas(createPageDoc('2026-12-01'), 1, withImage)).rejects.toBeInstanceOf(PaperImageLoadError)
    expect(fetch).not.toHaveBeenCalled()
  })

  test('이미지가 없는 종이는 주소 앞부분이 없어도 그린다', async () => {
    await renderPageCanvas(createPageDoc('2026-12-01'), 1, plain)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('이미지를 불러오지 못하면 이미지 없이 만들지 않고 멈춘다', () => {
  test('응답이 실패면 PaperImageLoadError, 아무것도 더 그리지 않는다', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('x', { status: 404 }))
    const err = await renderPagePng(createPageDoc('2026-12-01'), 1, withImage, undefined, undefined, BASE).catch((e) => e)
    expect(err).toBeInstanceOf(PaperImageLoadError)
    expect(calls).toEqual(['paper'])
  })

  test('연결이 끊겨 받지 못해도 같다', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(renderPageCanvas(createPageDoc('2026-12-01'), 1, withImage, undefined, BASE)).rejects.toBeInstanceOf(PaperImageLoadError)
  })

  test('그림으로 풀지 못해도 같다', async () => {
    vi.mocked(createImageBitmap).mockRejectedValueOnce(new Error('bad image'))
    await expect(renderPageCanvas(createPageDoc('2026-12-01'), 1, withImage, undefined, BASE)).rejects.toBeInstanceOf(PaperImageLoadError)
  })

  test('책도 장 하나가 실패하면 멈춘다', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('x', { status: 500 }))
    const page = { key: '2026-12-01', date: '2026-12-01', seq: 1, openedAt: '2026-11-30T15:00:00Z', closedAt: '2026-12-01T15:00:00Z', paper: withImage }
    await expect(renderBookPage(new Y.Doc(), page, 0, 1, 1, undefined, BASE)).rejects.toBeInstanceOf(PaperImageLoadError)
  })
})
