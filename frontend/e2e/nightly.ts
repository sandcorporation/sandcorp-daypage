/**
 * PR 검사(pr-check e2e)와 밤 잡(.github/workflows/e2e-nightly.yml)의 칸 나눔(#437).
 * PR 검사에는 폭 360·768·1280 과 iPad 기본 화면(834)의 칸만 남기고, 그 밖의 폭·기기로만 도는 칸에는 `@nightly` 태그를 단다.
 * 칸을 지운 것이 아니라 main 에서 매일 밤 도는 잡으로 옮긴 것이다. 근거와 목록은 MATRIX-CUT.md.
 * playwright.config.ts 가 태그로 가른다: 기본은 `@nightly` 제외, `E2E_NIGHTLY=1`(pnpm e2e:nightly)이면 `@nightly` 만.
 */
export const PR_WIDTHS: readonly number[] = [360, 768, 1280]

const NIGHTLY = { tag: '@nightly' } as const

/** 이 폭들 가운데 PR 폭이 하나도 없으면 밤 잡 태그, 하나라도 있으면 PR 검사에 남긴다 */
export function nightlyFor(...widths: number[]): { tag?: '@nightly' } {
  return widths.length > 0 && !widths.some((w) => PR_WIDTHS.includes(w)) ? NIGHTLY : {}
}

/** 크기 목록을 PR 크기와 밤 크기로 가른다(한 칸이 크기를 차례로 도는 묶음 칸용) */
export function splitSizes<S extends { width: number }>(sizes: readonly S[]): { pr: S[]; night: S[] } {
  return { pr: sizes.filter((s) => PR_WIDTHS.includes(s.width)), night: sizes.filter((s) => !PR_WIDTHS.includes(s.width)) }
}

/**
 * 크기 목록을 `per` 개씩 묶어 [크기들, 시험 옵션] 으로 낸다. PR 폭의 크기는 PR 칸으로, 나머지는 밤 태그를 단 칸으로 묶인다(#437).
 * 한 시험 3초 한도 때문에 한 칸에 두세 크기씩 묶는다.
 */
export function sizeGroups<S extends { width: number }>(sizes: readonly S[], per: number): [S[], { tag?: '@nightly' }][] {
  const { pr, night } = splitSizes(sizes)
  const groups = (list: S[]) => Array.from({ length: Math.ceil(list.length / per) }, (_, i) => list.slice(i * per, i * per + per))
  return [...groups(pr).map((g): [S[], { tag?: '@nightly' }] => [g, {}]), ...groups(night).map((g): [S[], { tag?: '@nightly' }] => [g, { tag: '@nightly' }])]
}
