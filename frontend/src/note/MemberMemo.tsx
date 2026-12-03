import { useEffect, useRef, useState, type KeyboardEvent } from 'react'

export const MEMO_MAX = 40

/** 서버가 저장하는 꼴: 앞뒤를 떼고 이어진 공백·줄바꿈은 한 칸 */
const tidy = (text: string) => text.trim().replace(/\s+/g, ' ')

type Props = {
  label: string
  saved: string
  /** 저장에 성공하면 true */
  onSave: (memo: string) => Promise<boolean>
}

/**
 * 만든 사람만 보는 참여자 메모(#435). Enter나 칸을 벗어날 때 저장하고, 고치던 중의 Escape는 되돌린다.
 * 칸을 벗어나지 않은 채 창이 닫혀도 고친 글은 보낸다.
 */
export function MemberMemo({ label, saved, onSave }: Props) {
  // null이면 고치는 중이 아니라 저장된 글을 보인다
  const [draft, setDraft] = useState<string | null>(null)
  const sent = useRef<string | null>(null)
  const latest = useRef({ draft, saved, onSave })
  useEffect(() => {
    latest.current = { draft, saved, onSave }
  })

  useEffect(
    () => () => {
      const now = latest.current
      if (now.draft === null) return
      const memo = tidy(now.draft)
      if (memo !== now.saved && memo !== sent.current) void now.onSave(memo)
    },
    [],
  )

  async function commit() {
    if (draft === null) return
    const memo = tidy(draft)
    if (memo === saved) return setDraft(null)
    if (memo === sent.current) return
    sent.current = memo
    const ok = await onSave(memo)
    sent.current = null
    // 저장하는 사이에 더 고쳤으면 그 글을 남긴다. 실패해도 쓴 글은 남긴다.
    if (ok) setDraft((now) => (now !== null && tidy(now) === memo ? null : now))
  }

  function onKeyDown(e: KeyboardEvent) {
    // 한글을 조합하는 중의 키는 입력기의 것이다
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') void commit()
    if (e.key === 'Escape' && draft !== null && tidy(draft) !== saved) {
      e.stopPropagation()
      setDraft(null)
    }
  }

  return (
    <input
      className="member-memo"
      type="text"
      aria-label={label}
      placeholder="메모"
      maxLength={MEMO_MAX}
      autoComplete="off"
      enterKeyHint="done"
      value={draft ?? saved}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={onKeyDown}
    />
  )
}
