import { api } from '../api/client'
import { PAGE_HEIGHT, PAGE_WIDTH } from './geometry'
import { fitSide } from './photos'

/**
 * 노트 내지 이미지(종이 맨 아래 배경)를 올리기 전에 줄인다(명세 #509 「줄이기(브라우저)」).
 * 긴 변을 PAPER_IMAGE_MAX_SIDE 이하, PAPER_IMAGE_MAX_BYTES 이하로, 한도에 맞을 때까지 칸을 내려가며 계속 줄인다 —
 * 가장 작은 칸(1px)은 어떤 그림이든 한도보다 훨씬 작아서 한도 때문에 실패하는 길은 없다. 사진 줄이기(photos.ts)와는 따로다.
 */
export const PAPER_IMAGE_MAX_BYTES = 600_000
export const PAPER_IMAGE_MAX_SIDE = 2048
/** 올리기 입력으로 고르게 하는 형식 */
export const PAPER_IMAGE_ACCEPT = 'image/png'

/** 긴 변 칸(내림차순). 원본이 더 작으면 원본 크기에서 시작한다 */
export const PAPER_IMAGE_SIDES = [2048, 1536, 1024, 768, 512, 384, 256, 192, 128, 96, 64, 32, 16, 8, 1]
/** 칸마다 품질을 낮춰 가는 단계(손실 형식에만 쓴다) */
export const PAPER_IMAGE_QUALITIES = [0.92, 0.8, 0.65, 0.5, 0.35]

const WEBP = 'image/webp'
const JPEG = 'image/jpeg'
const PNG = 'image/png'

/** 알파가 255가 아닌 화소가 하나라도 있는가(RGBA 바이트열) */
export function hasTransparentPixel(rgba: ArrayLike<number>): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return true
  return false
}

/** 시도할 긴 변 칸: 원본이 2048 이하면 원본 크기부터, 그 아래 칸을 이어 1px까지 */
export function paperImageSides(width: number, height: number): number[] {
  const first = Math.min(Math.max(width, height, 1), PAPER_IMAGE_MAX_SIDE)
  return [first, ...PAPER_IMAGE_SIDES.filter((s) => s < first)]
}

/**
 * WebP를 못 만드는 브라우저가 대신 돌려준 형식에 따라 이어 할 일.
 * 투명 그림은 JPEG로 바꾸지 않는다(알파가 사라진다): 손실 없는 PNG(품질 칸 없음). 불투명은 JPEG(품질 칸).
 */
export function fallbackFormat(transparent: boolean): { type: string; qualities: (number | undefined)[] } {
  return transparent ? { type: PNG, qualities: [undefined] } : { type: JPEG, qualities: PAPER_IMAGE_QUALITIES }
}

/** 이 형식이 결과로 쓸 수 있는가: 투명 그림에 JPEG는 안 된다. 서버가 받는 형식(PNG·JPEG·WebP)만 */
export function usableFormat(type: string, transparent: boolean): boolean {
  if (type === WEBP || type === PNG) return true
  return type === JPEG && !transparent
}

/** 한 칸·형식·품질로 줄여 돌려주는 인코더(캔버스가 하는 일). 못 만들면 null */
export type PaperEncoder = (size: { width: number; height: number }, type: string, quality: number | undefined) => Promise<Blob | null>

export class PaperImageUnreadable extends Error {}

/**
 * 칸을 내려가며 한도에 맞는 첫 결과를 돌려준다. 캔버스를 모르는 순수한 순서 로직이라 인코더를 바꿔 시험한다.
 * 인코더가 어떤 칸에서도 못 만들 때만(그림을 못 다루는 환경) PaperImageUnreadable.
 */
export async function fitPaperImage(
  width: number,
  height: number,
  transparent: boolean,
  encode: PaperEncoder,
  maxBytes = PAPER_IMAGE_MAX_BYTES,
): Promise<{ blob: Blob; width: number; height: number }> {
  let webp = true // false가 되면 WebP를 못 만드는 브라우저
  for (const side of paperImageSides(width, height)) {
    const size = fitSide(width, height, side)
    if (webp) {
      for (const q of PAPER_IMAGE_QUALITIES) {
        const blob = await encode(size, WEBP, q)
        if (!blob) continue
        if (blob.type !== WEBP) {
          webp = false // 캔버스가 다른 형식을 돌려줬다: WebP 미지원
          if (blob.size <= maxBytes && usableFormat(blob.type, transparent)) return { blob, ...size }
          break
        }
        if (blob.size <= maxBytes) return { blob, ...size }
      }
    }
    if (!webp) {
      const { type, qualities } = fallbackFormat(transparent)
      for (const q of qualities) {
        const blob = await encode(size, type, q)
        if (blob && blob.size <= maxBytes && usableFormat(blob.type, transparent)) return { blob, ...size }
      }
    }
  }
  throw new PaperImageUnreadable()
}

/** 원본 화소를 줄 묶음으로 읽어 투명 화소가 있는지 본다(큰 그림도 한 번에 메모리에 올리지 않는다) */
async function bitmapHasTransparentPixel(bitmap: ImageBitmap): Promise<boolean> {
  const band = 256
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new PaperImageUnreadable()
  for (let y = 0; y < bitmap.height; y += band) {
    const h = Math.min(band, bitmap.height - y)
    canvas.height = h
    ctx.clearRect(0, 0, bitmap.width, h)
    ctx.drawImage(bitmap, 0, y, bitmap.width, h, 0, 0, bitmap.width, h)
    if (hasTransparentPixel(ctx.getImageData(0, 0, bitmap.width, h).data)) return true
  }
  return false
}

/** 고른 그림 파일을 올릴 수 있게 줄인다. 그림이 아니거나 못 읽는 파일이면 던진다 */
export async function shrinkPaperImage(file: Blob): Promise<{ data: Uint8Array; mime: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(file)
  try {
    const transparent = await bitmapHasTransparentPixel(bitmap)
    const encode: PaperEncoder = (size, type, quality) => {
      const canvas = document.createElement('canvas')
      canvas.width = size.width
      canvas.height = size.height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new PaperImageUnreadable()
      ctx.drawImage(bitmap, 0, 0, size.width, size.height)
      return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
    }
    const { blob, width, height } = await fitPaperImage(bitmap.width, bitmap.height, transparent, encode)
    return { data: new Uint8Array(await blob.arrayBuffer()), mime: blob.type, width, height }
  } finally {
    bitmap.close()
  }
}

/** 줄인 이미지를 올린다. 갱신된 종이(rev 포함)를 돌려준다 */
export function uploadPaperImage(noteId: string, data: Uint8Array, mime: string): Promise<unknown> {
  return api<unknown>(`/api/notes/${encodeURIComponent(noteId)}/paper-image`, {
    method: 'POST',
    body: new Blob([data as BlobPart], { type: mime }),
    headers: { 'Content-Type': mime },
  })
}

/** 내지 이미지를 지운다(원래 종이로). 갱신된 종이를 돌려준다 */
export function deletePaperImage(noteId: string): Promise<unknown> {
  return api<unknown>(`/api/notes/${encodeURIComponent(noteId)}/paper-image`, { method: 'DELETE' })
}

/** 내보내기에서 내지 이미지를 받거나 풀지 못했다. 이미지 없이 만들지 않고 멈춘다 */
export class PaperImageLoadError extends Error {
  constructor() {
    super('내지 이미지를 불러오지 못했어요')
    this.name = 'PaperImageLoadError'
  }
}

/** 화면의 `background-size: cover; center`와 같은 자르기: 원본에서 쓸 사각형 */
export function coverCrop(imageWidth: number, imageHeight: number, width: number, height: number) {
  const scale = Math.max(width / imageWidth, height / imageHeight)
  const sw = width / scale
  const sh = height / scale
  return { sx: (imageWidth - sw) / 2, sy: (imageHeight - sh) / 2, sw, sh }
}

/** 내지 이미지를 같은 출처로 받아 그림으로 푼다. 받지 못하거나 풀지 못하면 PaperImageLoadError */
export async function decodePaperImage(base: string, id: string): Promise<ImageBitmap> {
  try {
    const res = await fetch(`${base}/${encodeURIComponent(id)}`, { credentials: 'same-origin' })
    if (!res.ok) throw new PaperImageLoadError()
    return await createImageBitmap(await res.blob())
  } catch {
    throw new PaperImageLoadError()
  }
}

/** 장 전체(PAGE_WIDTH×PAGE_HEIGHT)를 덮도록 이미지를 그린다. 종이 색·무늬를 그린 바로 뒤, 사진·획·글보다 먼저 부른다 */
export function paintPaperImage(
  ctx: Pick<CanvasRenderingContext2D, 'setTransform' | 'drawImage'>,
  image: Pick<ImageBitmap, 'width' | 'height'> & CanvasImageSource,
  pixelScale: number,
): void {
  const { sx, sy, sw, sh } = coverCrop(image.width, image.height, PAGE_WIDTH, PAGE_HEIGHT)
  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0)
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, PAGE_WIDTH, PAGE_HEIGHT)
}
