/** 기록 목록의 「획 n개 · 글 상자 m개 · 사진 k장」. 글 상자를 세기 전에 봉인한 장(null)은 빼고(#425), 사진은 있을 때만(#434). */
export function pageCounts(strokes: number, textBoxes: number | null | undefined, photos?: number): string {
  // 좁은 칸에서 「글 상자 / 1개」로 갈리지 않게 항목 안은 줄바꿈 없는 공백
  const parts = [`획\u00a0${strokes}개`]
  if (textBoxes != null) parts.push(`글\u00a0상자\u00a0${textBoxes}개`)
  if (photos) parts.push(`사진\u00a0${photos}장`)
  return parts.join(' · ')
}
