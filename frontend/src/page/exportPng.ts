import * as Y from 'yjs'
import { formatClock, formatHourRange, formatShortDate, kstDay, parsePageKey, seqTail } from '../note/time'
import { readStrokes, readTextBoxes, textBoxContent, type TextBox } from './doc'
import { LINE_GAP, PAGE_HEIGHT, PAGE_WIDTH } from './geometry'
import { layerOf, layerPlan, readLayers } from './layers'
import { paintColorStrokes, paintLayers, paintPaper } from './render'
import type { Paper } from './paper'
import { decodePaperImage, paintPaperImage, PaperImageLoadError } from './paperImage'
import { decodePhoto, readPhotos } from './photos'
import { textStyle } from './textStyle'

export const SANS = "'Gothic A1', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif"

export type Marks = Record<string, Record<string, unknown> | undefined>
export type Run = { text: string; marks: Marks }

/** 글 상자 내용을 문단마다 서식 조각 배열로 읽는다. */
export function paragraphsOf(doc: Y.Doc, boxId: string): Run[][] {
  const fragment = textBoxContent(doc, boxId)
  if (!fragment) return []
  return fragment.toArray().map((node) => {
    const runs: Run[] = []
    const visit = (n: unknown) => {
      if (n instanceof Y.XmlText) {
        for (const op of n.toDelta() as { insert: unknown; attributes?: Marks }[]) {
          if (typeof op.insert === 'string') runs.push({ text: op.insert, marks: op.attributes ?? {} })
        }
      } else if (n instanceof Y.XmlElement) {
        if (n.nodeName === 'hardBreak') runs.push({ text: '\n', marks: {} })
        n.toArray().forEach(visit)
      }
    }
    visit(node)
    return runs
  })
}

/** 문단의 서식 조각을 줄바꿈(Shift+Enter) 기준으로 나눈다. */
export function linesOf(runs: Run[]): Run[][] {
  const lines: Run[][] = [[]]
  for (const run of runs) {
    const parts = run.text.split('\n')
    parts.forEach((part, i) => {
      if (i > 0) lines.push([])
      if (part) lines[lines.length - 1].push({ text: part, marks: run.marks })
    })
  }
  return lines
}

/** 한 줄을 폭에 맞춰 접는다. 공백에서 먼저 끊고, 한 단어가 너무 길면 글자 단위로 자른다. */
export function wrapLine(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  if (text === '') return ['']
  const words = text.match(/\S+\s*|\s+/g) ?? [text]
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    if (measure(line + word) <= maxWidth) {
      line += word
      continue
    }
    if (line) lines.push(line)
    line = ''
    if (measure(word) <= maxWidth) {
      line = word
      continue
    }
    for (const ch of word) {
      if (measure(line + ch) > maxWidth && line) {
        lines.push(line)
        line = ''
      }
      line += ch
    }
  }
  if (line || lines.length === 0) lines.push(line)
  return lines
}

type Piece = { text: string; marks: Marks }

function wrapRuns(ctx: CanvasRenderingContext2D, runs: Run[], box: TextBox, maxWidth: number): Piece[][] {
  // 서식이 섞인 문단을 글자 단위로 이어 붙이며 줄을 나눈다.
  const lines: Piece[][] = [[]]
  const text = runs.map((r) => r.text).join('')
  const plainLines = wrapLine(text, maxWidth, (s) => {
    ctx.font = textStyle(box, {}).canvasFont
    return ctx.measureText(s).width
  })
  // 줄 경계(글자 위치)를 서식 조각에 적용한다.
  const breaks = new Set<number>()
  let pos = 0
  for (const l of plainLines.slice(0, -1)) {
    // 서식 조각은 코드 포인트 단위로 세므로 여기서도 같은 단위로 센다(이모지 등 서로게이트 쌍).
    pos += Array.from(l).length
    breaks.add(pos)
  }
  let index = 0
  for (const run of runs) {
    let chunk = ''
    for (const ch of run.text) {
      if (breaks.has(index) && (chunk || lines[lines.length - 1].length)) {
        if (chunk) lines[lines.length - 1].push({ text: chunk, marks: run.marks })
        lines.push([])
        chunk = ''
      }
      chunk += ch
      index++
    }
    if (chunk) lines[lines.length - 1].push({ text: chunk, marks: run.marks })
  }
  return lines
}

function paintTextBox(ctx: CanvasRenderingContext2D, doc: Y.Doc, box: TextBox): void {
  const padding = 6
  const maxWidth = box.width - padding * 2
  let y = box.y
  const hardLines = paragraphsOf(doc, box.id).flatMap(linesOf)
  for (const runs of hardLines) {
    for (const line of runs.length ? wrapRuns(ctx, runs, box, maxWidth) : [[]]) {
      let x = box.x + padding
      for (const piece of line) {
        const style = textStyle(box, piece.marks)
        ctx.font = style.canvasFont
        ctx.fillStyle = style.color
        ctx.textBaseline = 'middle'
        const baseline = y + LINE_GAP / 2
        ctx.fillText(piece.text, x, baseline)
        const w = ctx.measureText(piece.text).width
        if (style.underline || style.strike) {
          ctx.fillRect(x, style.underline ? baseline + style.size * 0.45 : baseline, w, Math.max(1, style.size / 14))
        }
        x += w
      }
      y += LINE_GAP
    }
  }
}

/** 장 전체를 캔버스 한 장에 그린다(종이 + 사진 + 획 + 글 상자). PNG 저장과 책(PDF)이 함께 쓴다. */
export async function renderPageCanvas(
  doc: Y.Doc,
  pixelScale = 1,
  paper?: Paper,
  /** 사진 주소 앞부분(photoBase). 없으면 사진은 빼고 그린다 */
  photos?: string,
  /** 내지 이미지 주소 앞부분(paperImageBase). paper.image가 있는데 받지 못하면 PaperImageLoadError로 멈춘다 */
  paperImages?: string,
): Promise<HTMLCanvasElement> {
  await document.fonts?.ready
  const canvas = document.createElement('canvas')
  canvas.width = PAGE_WIDTH * pixelScale
  canvas.height = PAGE_HEIGHT * pixelScale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas를 쓸 수 없어요')
  paintPaper(ctx, pixelScale, paper)
  // 내지 이미지는 종이 색·무늬 바로 위, 사진·채색·잉크 아래
  if (paper?.image) {
    // 주소를 못 받았다면 호출 실수다. 이미지를 조용히 빼면 배경 없는 파일이 저장되니 실패로 멈춘다
    if (!paperImages) throw new PaperImageLoadError()
    const image = await decodePaperImage(paperImages, paper.image)
    paintPaperImage(ctx, image, pixelScale)
    image.close()
  }
  // 사진은 종이 위, 채색·잉크 아래
  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0)
  for (const photo of photos ? readPhotos(doc) : []) {
    const image = await decodePhoto(photos!, photo)
    if (!image) continue
    ctx.drawImage(image, photo.x, photo.y, photo.width, photo.height)
    image.close()
  }
  // 내가 숨긴 레이어도 담는다(모두가 본 페이지 그대로). 채색은 종이 위에 multiply로, 그 위에 펜·형광펜.
  const strokes = readStrokes(doc)
  const layers = readLayers(doc)
  const opacityOf = (id: string) => layers.find((l) => l.id === id)?.opacity ?? 1
  paintColorStrokes(ctx, strokes, pixelScale, (s) => opacityOf(layerOf(s, layers)))
  paintLayers(ctx, layerPlan(strokes, layers), pixelScale)
  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0)
  for (const box of readTextBoxes(doc)) paintTextBox(ctx, doc, box)
  return canvas
}

/** 저장한 그림 아래 띠의 글: 왼쪽 노트 이름, 오른쪽 장의 날짜와 열려 있던 시간. */
export type PngCaption = { noteName: string; period: string }

/** 아래 띠 높이(장 좌표) */
export const CAPTION_HEIGHT = 96
const CAPTION_MARGIN = 48
const CAPTION_NAME_FONT = `700 34px ${SANS}`
const CAPTION_PERIOD_FONT = `400 30px ${SANS}`

export function pngCaption(noteName: string, pageKey: string, span?: { openedAt: string; closedAt: string }): PngCaption {
  const { date, seq } = parsePageKey(pageKey)
  const range = span ? formatHourRange(span.openedAt, span.closedAt) : null
  return { noteName: noteName.trim() || '이름 없는 노트', period: `${formatShortDate(date)}${seqTail(seq)}${range ? ` · ${range}` : ''}` }
}

/** 폭에 맞지 않는 글은 끝을 「…」로 줄인다. */
export function ellipsize(text: string, maxWidth: number, measure: (s: string) => number): string {
  if (measure(text) <= maxWidth) return text
  const chars = [...text]
  while (chars.length > 0 && measure(`${chars.join('')}…`) > maxWidth) chars.pop()
  return `${chars.join('').trimEnd()}…`
}

/** 그린 장 아래에 띠를 덧붙인다. 띠 색은 종이 색과 상관없이 같고 선으로 갈라, 종이에 쓴 글로 보이지 않는다(#430-10). */
async function withCaption(page: HTMLCanvasElement, caption: PngCaption, pixelScale: number): Promise<HTMLCanvasElement> {
  // 화면에서 아직 쓰지 않은 글자 조각 글꼴도 받아 둔다
  const text = caption.noteName + caption.period
  await Promise.all([CAPTION_NAME_FONT, CAPTION_PERIOD_FONT].map((font) => document.fonts?.load?.(font, text))).catch(() => {})
  const canvas = document.createElement('canvas')
  canvas.width = page.width
  canvas.height = page.height + CAPTION_HEIGHT * pixelScale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas를 쓸 수 없어요')
  ctx.drawImage(page, 0, 0)
  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0)
  ctx.fillStyle = '#eceae4'
  ctx.fillRect(0, PAGE_HEIGHT, PAGE_WIDTH, CAPTION_HEIGHT)
  ctx.fillStyle = '#9a9eab'
  ctx.fillRect(0, PAGE_HEIGHT, PAGE_WIDTH, 2)
  ctx.textBaseline = 'middle'
  const y = PAGE_HEIGHT + CAPTION_HEIGHT / 2
  ctx.fillStyle = '#5e6270'
  ctx.font = CAPTION_PERIOD_FONT
  ctx.textAlign = 'right'
  ctx.fillText(caption.period, PAGE_WIDTH - CAPTION_MARGIN, y)
  const room = PAGE_WIDTH - CAPTION_MARGIN * 3 - ctx.measureText(caption.period).width
  ctx.font = CAPTION_NAME_FONT
  ctx.textAlign = 'left'
  ctx.fillText(ellipsize(caption.noteName, room, (s) => ctx.measureText(s).width), CAPTION_MARGIN, y)
  return canvas
}

/** 장 전체를 한 장의 PNG로 그린다(종이 + 획 + 글 상자). caption이 있으면 아래에 띠를 덧붙인다. */
export async function renderPagePng(
  doc: Y.Doc,
  pixelScale = 1,
  paper?: Paper,
  photos?: string,
  caption?: PngCaption,
  paperImages?: string,
): Promise<Blob> {
  const page = await renderPageCanvas(doc, pixelScale, paper, photos, paperImages)
  const canvas = caption ? await withCaption(page, caption, pixelScale) : page
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('이미지를 만들지 못했어요'))), 'image/png'),
  )
}

/** 저장 파일 이름 `daypage-<노트 이름>-<꼬리>.<확장자>`. 파일 이름에 못 쓰는 글자는 _로 바꾼다. */
export function exportFileName(noteName: string, tail: string, ext = 'png'): string {
  const safe = noteName.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'note'
  return `daypage-${safe}-${tail}.${ext}`
}

/**
 * 장 하나의 파일 이름 꼬리. 하루를 다 채우지 않은 장은 열린 날짜 뒤에 기간을 붙인다(`2026-10-21 00.00–11.00`). 장 키의
 * 순번(`-2`)은 붙이지 않는다: 시각이 이미 장을 가른다(#452-19).
 * 날을 넘으면 끝에도 숫자 날짜를 붙인다(`2026-12-02 21.00–2026-12-03 05.14`). 화면 글(`12월 3일`)은 쓰지 않는다.
 * `:`는 파일 이름에 못 써서 `.`로 쓴다.
 */
export function pageFileTail(pageKey: string, span?: { openedAt: string; closedAt: string }): string {
  if (!span || !formatHourRange(span.openedAt, span.closedAt)) return pageKey
  const clock = (iso: string) => formatClock(iso).replace(':', '.')
  const endDay = kstDay(span.closedAt) === kstDay(span.openedAt) ? '' : `${kstDay(span.closedAt)} `
  return `${kstDay(span.openedAt)} ${clock(span.openedAt)}–${endDay}${clock(span.closedAt)}`
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
