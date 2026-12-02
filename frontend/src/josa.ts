const HANGUL_FIRST = 0xac00
const HANGUL_LAST = 0xd7a3
const JONGSEONG_COUNT = 28
/** 읽은 소리가 받침으로 끝나는 숫자(영·일·삼·육·칠·팔)와 영문 끝 글자(l·m·n). */
const CLOSED_ENDINGS = /[013678lmn]/i
/**
 * 영문 낱말 끝이 이 글자면 우리말로 읽는 소리가 낱말마다 갈린다: Book(북)·Cup(컵)은 받침이 있고
 * Desk(데스크)·Note(노트)·Bed(베드)는 없다. 소리를 알 수 없으니 「을(를)」로 둔다.
 */
const UNSURE_ENDINGS = /[kptbdgce]/i

export type Josa = '을' | '를' | '을(를)'

/** 낱말 뒤에 붙일 '을'/'를'. 끝의 괄호·기호·그림 글자는 건너뛰고 마지막으로 읽히는 글자를 본다. 소리를 알 수 없는 영문 끝이면 「을(를)」. */
export function eulReul(word: string): Josa {
  const text = word.normalize('NFC')
  const last = text.match(/[\p{L}\p{N}](?=[^\p{L}\p{N}]*$)/u)?.[0] ?? ''
  const code = last.charCodeAt(0)
  if (code >= HANGUL_FIRST && code <= HANGUL_LAST) return (code - HANGUL_FIRST) % JONGSEONG_COUNT !== 0 ? '을' : '를'
  // ng 로 끝나면(Ring·Meeting) 받침 소리다
  if (/ng[^\p{L}\p{N}]*$/iu.test(text)) return '을'
  if (CLOSED_ENDINGS.test(last)) return '을'
  if (UNSURE_ENDINGS.test(last)) return '을(를)'
  return '를'
}
