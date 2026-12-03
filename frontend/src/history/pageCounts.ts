/**
 * 기록 목록의 「쓴 사람 n명 · 획 n개 · 글 상자 m개 · 사진 k장」. 0인 것은 뺀다(#443-26).
 * 글 상자를 세기 전에 봉인한 장은 글 상자 수가 없다(null, #425).
 */
export function pageCounts(writers: number, strokes: number, textBoxes: number | null | undefined, photos?: number): string {
  // 좁은 칸에서 「글 상자 / 1개」로 갈리지 않게 항목 안은 줄바꿈 없는 공백
  const parts = [`쓴 사람 ${writers}명`]
  if (strokes) parts.push(`획\u00a0${strokes}개`)
  if (textBoxes) parts.push(`글\u00a0상자\u00a0${textBoxes}개`)
  if (photos) parts.push(`사진\u00a0${photos}장`)
  return parts.join(' · ')
}
