/** 기록 목록의 「획 n개 · 글 상자 m개」. 글 상자를 세기 전에 봉인한 장(null)은 획 수만(#425). */
export function pageCounts(strokes: number, textBoxes: number | null | undefined): string {
  // 좁은 칸에서 「글 상자 / 1개」로 갈리지 않게 항목 안은 줄바꿈 없는 공백
  const stroke = `획\u00a0${strokes}개`
  return textBoxes == null ? stroke : `${stroke} · 글\u00a0상자\u00a0${textBoxes}개`
}
