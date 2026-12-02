/** 기록 목록의 「획 n개 · 글 상자 m개」. 글 상자를 세기 전에 봉인한 장(null)은 획 수만(#425). */
export function pageCounts(strokes: number, textBoxes: number | null | undefined): string {
  return textBoxes == null ? `획 ${strokes}개` : `획 ${strokes}개 · 글 상자 ${textBoxes}개`
}
