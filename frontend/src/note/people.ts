export type Person = { nickname: string; color: string; isMe: boolean }

export const displayName = (p: Person) => (p.isMe ? `${p.nickname}(나)` : p.nickname)

/** 닉네임의 이름씨(졸린 수달 → 수달). 번호가 붙은 닉네임(졸린 수달 2)도 이름씨만. */
function noun(nickname: string): string {
  const parts = nickname.split(' ')
  return parts.length >= 2 ? parts[1] : parts[0]
}

/** 닉네임의 이름씨 첫 글자(졸린 수달 → 수). */
export function initial(nickname: string): string {
  return noun(nickname).charAt(0)
}

/**
 * 얼굴에 쓸 글자. 첫 글자가 같은 사람이 둘 이상이면(수달·수박) 그 사람들만 두 글자로 구분한다.
 * 이름씨까지 같으면(수달 둘) 두 글자로도 같으니 첫 글자만 둔다 — 그때는 얼굴 색과 닉네임 목록이 구분한다.
 */
export function initials(people: Person[]): string[] {
  const firsts = people.map((p) => initial(p.nickname))
  return people.map((p, i) => {
    const same = people.some((q, j) => j !== i && firsts[j] === firsts[i] && noun(q.nickname) !== noun(p.nickname))
    return same ? Array.from(noun(p.nickname)).slice(0, 2).join('') : firsts[i]
  })
}

// 서버(nicknames.MEMBER_COLORS)가 나눠 주는 얼굴 색 이름. 색 동그라미만으로는 색을 못 보는 사람이 구분할 수 없어 목록에 이름을 붙인다.
const COLOR_NAMES: Record<string, string> = {
  '#2a47b0': '파랑',
  '#c2410c': '주황',
  '#16794f': '초록',
  '#6d28d9': '보라',
  '#b91c1c': '빨강',
  '#0e7490': '청록',
  '#a21caf': '자주',
  '#4d7c0f': '연두',
  '#be185d': '분홍',
  '#172554': '남색',
  // 바꾸기 전의 남색(배포가 겹치는 동안 들어온 참여자에게 남을 수 있다)
  '#1d4ed8': '남색',
  '#92400e': '갈색',
  '#374151': '회색',
}

/** 서버가 준 색이면 그 이름(없으면 빈 문자열). */
export const colorName = (color: string): string => COLOR_NAMES[color.toLowerCase()] ?? ''
