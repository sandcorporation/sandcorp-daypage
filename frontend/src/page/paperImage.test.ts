// @vitest-environment node
import { describe, expect, test } from 'vitest'
import {
  coverCrop,
  fallbackFormat,
  fitPaperImage,
  hasTransparentPixel,
  PAPER_IMAGE_MAX_BYTES,
  PAPER_IMAGE_SIDES,
  paperImageSides,
  PaperImageUnreadable,
  usableFormat,
  type PaperEncoder,
} from './paperImage'

/** 화소 수·품질에 따라 크기가 정해지는 인코더 대역. bytesPerPixel이 클수록 노이즈가 심한 그림 */
function fakeEncoder(bytesPerPixel: number, opts: { webp?: boolean; fallbackType?: string } = {}) {
  const calls: { width: number; height: number; type: string; quality: number | undefined }[] = []
  const encode: PaperEncoder = async (size, type, quality) => {
    calls.push({ ...size, type, quality })
    const made = type === 'image/webp' && opts.webp === false ? (opts.fallbackType ?? 'image/png') : type
    const q = made === 'image/png' ? 1 : (quality ?? 1)
    const bytes = Math.max(1, Math.ceil(size.width * size.height * bytesPerPixel * q))
    return { size: bytes, type: made } as Blob // 크기만 보면 된다(큰 버퍼를 만들지 않는다)
  }
  return { encode, calls }
}

describe('알파 검사', () => {
  test('알파가 255가 아닌 화소가 하나라도 있으면 투명이다', () => {
    expect(hasTransparentPixel(new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]))).toBe(false)
    expect(hasTransparentPixel(new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 254]))).toBe(true)
    expect(hasTransparentPixel(new Uint8ClampedArray([0, 0, 0, 0]))).toBe(true)
    expect(hasTransparentPixel(new Uint8ClampedArray([]))).toBe(false)
  })
})

describe('칸', () => {
  test('원본이 2048보다 크면 2048부터 1px까지 정해진 칸을 내려간다', () => {
    expect(paperImageSides(4000, 3000)).toEqual([2048, 1536, 1024, 768, 512, 384, 256, 192, 128, 96, 64, 32, 16, 8, 1])
    expect(PAPER_IMAGE_SIDES.at(-1)).toBe(1)
  })

  test('원본이 더 작으면 늘리지 않고 원본 긴 변에서 시작해 그 아래 칸을 잇는다', () => {
    expect(paperImageSides(900, 600)).toEqual([900, 768, 512, 384, 256, 192, 128, 96, 64, 32, 16, 8, 1])
    expect(paperImageSides(1, 1)).toEqual([1])
    expect(paperImageSides(2048, 10)).toEqual(PAPER_IMAGE_SIDES)
  })

  test('형식 선택: 투명은 JPEG로 바꾸지 않는다', () => {
    expect(fallbackFormat(true)).toEqual({ type: 'image/png', qualities: [undefined] })
    expect(fallbackFormat(false).type).toBe('image/jpeg')
    expect(usableFormat('image/jpeg', true)).toBe(false)
    expect(usableFormat('image/jpeg', false)).toBe(true)
    expect(usableFormat('image/png', true)).toBe(true)
    expect(usableFormat('image/webp', true)).toBe(true)
    expect(usableFormat('image/gif', false)).toBe(false)
  })
})

describe('줄이기', () => {
  test('한도에 이미 맞으면 원본 크기·첫 품질로 한 번에 끝난다', async () => {
    const { encode, calls } = fakeEncoder(0.1)
    const out = await fitPaperImage(1000, 500, false, encode)
    expect(out.blob.size).toBeLessThanOrEqual(PAPER_IMAGE_MAX_BYTES)
    expect(out.width).toBe(1000)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ type: 'image/webp', width: 1000, height: 500 })
  })

  test('2048px보다 큰 입력은 긴 변 2048 이하로 맞춘다', async () => {
    const { encode } = fakeEncoder(0.02)
    const out = await fitPaperImage(6000, 3000, false, encode)
    expect(Math.max(out.width, out.height)).toBeLessThanOrEqual(2048)
    expect(out.blob.size).toBeLessThanOrEqual(PAPER_IMAGE_MAX_BYTES)
  })

  test('노이즈가 심한 큰 입력도 항상 600KB 이하로 끝난다(실패 경로 없음)', async () => {
    for (const bytesPerPixel of [0.5, 3, 40, 1000, 1e6]) {
      for (const [w, h] of [[8000, 6000], [2048, 2048], [4000, 100], [3, 3000]]) {
        const { encode } = fakeEncoder(bytesPerPixel)
        const out = await fitPaperImage(w, h, false, encode)
        expect(out.blob.size).toBeLessThanOrEqual(PAPER_IMAGE_MAX_BYTES)
        expect(Math.max(out.width, out.height)).toBeLessThanOrEqual(2048)
      }
    }
  })

  test('칸마다 품질을 낮춰 본 뒤에야 다음 칸으로 내려간다', async () => {
    const { encode, calls } = fakeEncoder(0.8) // 2048x1536은 가장 낮은 품질에서도 한도를 넘고 더 낮은 칸에서 맞는다
    await fitPaperImage(2048, 1536, false, encode)
    const firstSide = calls.filter((c) => c.width === 2048)
    expect(firstSide.map((c) => c.quality)).toEqual([0.92, 0.8, 0.65, 0.5, 0.35])
    expect(calls.at(-1)!.width).toBeLessThan(2048)
  })

  test('가장 작은 칸까지 내려가도 1px 칸은 한도보다 훨씬 작다', async () => {
    const { encode, calls } = fakeEncoder(1e6)
    const out = await fitPaperImage(5000, 5000, false, encode)
    expect(out.width).toBeLessThan(5)
    expect(calls.at(-1)).toMatchObject({ type: 'image/webp' })
  })

  test('WebP를 못 만드는 브라우저: 투명 입력은 PNG로 줄이고 알파가 남는다(JPEG로 바꾸지 않는다)', async () => {
    const { encode, calls } = fakeEncoder(4, { webp: false })
    const out = await fitPaperImage(2000, 1500, true, encode)
    expect(out.blob.type).toBe('image/png')
    expect(out.blob.size).toBeLessThanOrEqual(PAPER_IMAGE_MAX_BYTES)
    expect(calls.some((c) => c.type === 'image/jpeg')).toBe(false)
    // 칸을 내려가 한도에 맞춘다
    expect(out.width).toBeLessThan(2000)
  })

  test('WebP를 못 만드는 브라우저: 불투명 입력은 JPEG를 쓴다', async () => {
    const { encode, calls } = fakeEncoder(4, { webp: false })
    const out = await fitPaperImage(2000, 1500, false, encode)
    expect(out.blob.type).toBe('image/jpeg')
    expect(out.blob.size).toBeLessThanOrEqual(PAPER_IMAGE_MAX_BYTES)
    expect(calls.filter((c) => c.type === 'image/webp')).toHaveLength(1) // 한 번 확인한 뒤로는 WebP를 다시 묻지 않는다
  })

  test('WebP를 못 만들어 PNG가 돌아왔는데 이미 한도에 맞으면 그대로 쓴다(투명도 남는다)', async () => {
    const { encode, calls } = fakeEncoder(0.01, { webp: false })
    const out = await fitPaperImage(800, 600, true, encode)
    expect(out.blob.type).toBe('image/png')
    expect(calls).toHaveLength(1)
  })

  test('투명 입력에 인코더가 JPEG만 돌려주면 쓰지 않고 칸을 내려가다 끝내 못 만들면 그림을 못 다루는 것으로 본다', async () => {
    const encode: PaperEncoder = async () => ({ size: 1, type: 'image/jpeg' }) as Blob
    await expect(fitPaperImage(100, 100, true, encode)).rejects.toBeInstanceOf(PaperImageUnreadable)
  })

  test('인코더가 아무것도 못 만들면(null) 그림을 못 다루는 것으로 본다', async () => {
    await expect(fitPaperImage(100, 100, false, async () => null)).rejects.toBeInstanceOf(PaperImageUnreadable)
  })
})

describe('coverCrop(화면의 cover·center와 같은 자르기)', () => {
  test('가로로 넓은 원본은 양옆을 같게 잘라 장 비율에 맞춘다', () => {
    const { sx, sy, sw, sh } = coverCrop(2000, 624, 1600, 2496)
    expect(sy).toBe(0)
    expect(sh).toBe(624)
    expect(sw / sh).toBeCloseTo(1600 / 2496)
    expect(sx).toBeCloseTo((2000 - sw) / 2)
  })

  test('세로로 긴 원본은 위아래를 같게 자른다', () => {
    const { sx, sy, sw, sh } = coverCrop(400, 4000, 1600, 2496)
    expect(sx).toBe(0)
    expect(sw).toBe(400)
    expect(sh / sw).toBeCloseTo(2496 / 1600)
    expect(sy).toBeCloseTo((4000 - sh) / 2)
  })

  test('장과 같은 비율이면 자르지 않는다', () => {
    expect(coverCrop(800, 1248, 1600, 2496)).toEqual({ sx: 0, sy: 0, sw: 800, sh: 1248 })
  })
})
