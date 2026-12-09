// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { DEFAULT_PAPER, normalizePaper, paperImageBase, paperPalette, paperRev, paperStyle, PAPER_COLORS } from './paper'

describe('노트 종이', () => {
  test('모르는 값·빠진 값은 기본 줄 노트로 채운다', () => {
    expect(normalizePaper(undefined)).toEqual(DEFAULT_PAPER)
    expect(normalizePaper({ pattern: 'stars', margin: 'yes', color: 'pink' })).toEqual(DEFAULT_PAPER)
    expect(normalizePaper({ pattern: 'dot' })).toEqual({ ...DEFAULT_PAPER, pattern: 'dot' })
  })

  test('줄 노트(기본)는 지금까지와 같은 32 간격 줄과 왼쪽 여백 선', () => {
    const s = paperStyle(DEFAULT_PAPER)
    expect(s.backgroundColor).toBe(PAPER_COLORS.white.ground)
    expect(s.backgroundImage).toContain('linear-gradient(90deg')
    expect(s.backgroundSize).toContain('100% 32px')
  })

  test('무지에 여백 선을 끄면 무늬가 없다', () => {
    expect(paperStyle({ pattern: 'blank', margin: false, color: 'cream' })).toEqual({
      backgroundColor: PAPER_COLORS.cream.ground,
      backgroundImage: 'none',
      backgroundSize: undefined,
      backgroundPosition: undefined,
    })
  })

  test('모눈은 가로·세로 줄, 점은 점 무늬', () => {
    expect(paperStyle({ pattern: 'grid', margin: false, color: 'white' }).backgroundImage?.match(/linear-gradient/g)).toHaveLength(2)
    expect(paperStyle({ pattern: 'dot', margin: false, color: 'white' }).backgroundImage).toContain('radial-gradient')
  })
})

describe('직접 고른 종이 색', () => {
  test('색 코드는 소문자로 받아들이고, 없앤 칠판은 흰 종이가 된다', () => {
    expect(normalizePaper({ color: '#FDE8EF' }).color).toBe('#fde8ef')
    expect(normalizePaper({ color: 'chalk' }).color).toBe('white')
    expect(normalizePaper({ color: '#fde8e' }).color).toBe('white')
  })

  test('밝은 색이면 무늬를 바탕보다 조금 어둡게, 어두운 색이면 조금 밝게 그린다', () => {
    const light = paperPalette('#fde8ef')
    expect(light.ground).toBe('#fde8ef')
    expect(luma(light.rule)).toBeLessThan(luma(light.ground))
    expect(luma(light.dot)).toBeLessThan(luma(light.rule))
    const dark = paperPalette('#203040')
    expect(luma(dark.rule)).toBeGreaterThan(luma(dark.ground))
  })

  test('기본 색은 정해 둔 색표를 그대로 쓴다', () => {
    expect(paperPalette('white')).toEqual(PAPER_COLORS.white)
    expect(paperStyle({ pattern: 'lined', margin: false, color: '#fde8ef' }).backgroundColor).toBe('#fde8ef')
  })
})

const IMAGE = 'a1'.repeat(16)

describe('내지 이미지', () => {
  test('이미지 id는 32자리 16진수일 때만 싣는다', () => {
    expect(normalizePaper({ image: IMAGE })).toEqual({ ...DEFAULT_PAPER, image: IMAGE })
    expect(normalizePaper({ image: 'x' })).toEqual(DEFAULT_PAPER)
    expect(normalizePaper({ image: 7 })).toEqual(DEFAULT_PAPER)
    expect('image' in normalizePaper({})).toBe(false)
  })

  test('판 번호는 0 이상의 정수일 때만 읽는다(구판 서버는 주지 않는다)', () => {
    expect(paperRev({ rev: 5 })).toBe(5)
    expect(paperRev({ rev: 0 })).toBe(0)
    expect(paperRev({})).toBeUndefined()
    expect(paperRev({ rev: '5' })).toBeUndefined()
    expect(paperRev({ rev: -1 })).toBeUndefined()
    expect(paperRev(null)).toBeUndefined()
  })

  test('이미지가 없으면 지금과 같다', () => {
    const paper = { pattern: 'lined', margin: true, color: 'white' } as const
    expect(paperStyle(paper, 1, '/api/notes/n1/paper-image')).toEqual(paperStyle(paper))
    expect(paperStyle({ ...paper, image: IMAGE })).toEqual(paperStyle(paper)) // 주소 앞부분이 없으면 못 그린다
  })

  test('이미지는 색·무늬 위, 그 밖의 모든 층 아래(맨 아래)에 장 전체를 덮게 깐다', () => {
    const paper = { pattern: 'lined', margin: true, color: 'cream', image: IMAGE } as const
    const plain = paperStyle({ ...paper, image: undefined })
    const s = paperStyle(paper, 1, '/api/notes/n1/paper-image')
    // 배경색은 그대로, 그 위 무늬 층 맨 앞(CSS에서는 맨 위)에 이미지가 오고 나머지 무늬는 그대로 뒤따른다
    expect(s.backgroundColor).toBe(plain.backgroundColor)
    expect(s.backgroundImage).toBe(`url("/api/notes/n1/paper-image/${IMAGE}"), ${plain.backgroundImage}`)
    expect(s.backgroundSize).toBe(`cover, ${plain.backgroundSize}`)
    expect(s.backgroundPosition).toBe(`center, ${plain.backgroundPosition}`)
    // 이미지만 반복하지 않고 무늬는 지금처럼 반복한다
    expect(s.backgroundRepeat).toBe('no-repeat, repeat, repeat')
  })

  test('무늬가 하나도 없는 종이에도 이미지만 깐다', () => {
    const s = paperStyle({ pattern: 'blank', margin: false, color: 'white', image: IMAGE }, 1, '/api/notes/n1/paper-image')
    expect(s.backgroundImage).toBe(`url("/api/notes/n1/paper-image/${IMAGE}")`)
    expect(s.backgroundRepeat).toBe('no-repeat')
  })

  test('운영자 화면은 admin 주소를 쓴다', () => {
    expect(paperImageBase('n 1')).toBe('/api/notes/n%201/paper-image')
    expect(paperImageBase('n1', true)).toBe('/api/admin/notes/n1/paper-image')
    const s = paperStyle({ ...DEFAULT_PAPER, image: IMAGE }, 1, paperImageBase('n1', true))
    expect(s.backgroundImage).toContain(`url("/api/admin/notes/n1/paper-image/${IMAGE}")`)
  })
})

function luma(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114
}
