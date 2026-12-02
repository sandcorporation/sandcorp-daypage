import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'

export const MEMO_MAX = 40
/** 이보다 길어지면 칸 끝에 「n/40」을 보인다 */
const MEMO_NEAR = 30
const SAVED_MS = 1_500

/** 서버가 저장하는 꼴: 앞뒤를 떼고 이어진 공백·줄바꿈은 한 칸 */
const tidy = (text: string) => text.trim().replace(/\s+/g, ' ')
/** 서버처럼 코드 포인트로 센다. input 의 maxLength 는 UTF-16 단위라 이모지에서 어긋난다 */
const size = (memo: string) => [...memo].length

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
  const [justSaved, setJustSaved] = useState(false)
  const flash = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(flash.current), [])
  const box = useRef<HTMLTextAreaElement>(null)
  const countId = useId()
  const value = draft ?? saved
  const length = size(tidy(value))
  const tooLong = length > MEMO_MAX
  // 한 줄 칸이지만 길면 두 줄까지 늘어난다(높이 상한은 CSS)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`
  }, [value])
  const latest = useRef({ draft, saved, onSave })
  useEffect(() => {
    latest.current = { draft, saved, onSave }
  })

  useEffect(
    () => () => {
      const now = latest.current
      if (now.draft === null) return
      const memo = tidy(now.draft)
      if (size(memo) <= MEMO_MAX && memo !== now.saved && memo !== sent.current) void now.onSave(memo)
    },
    [],
  )

  async function commit() {
    if (draft === null) return
    const memo = tidy(draft)
    if (memo === saved) return setDraft(null)
    // 넘친 글은 보내지 않고 칸에 남긴다
    if (memo === sent.current || size(memo) > MEMO_MAX) return
    sent.current = memo
    const ok = await onSave(memo)
    sent.current = null
    // 저장하는 사이에 더 고쳤으면 그 글을 남긴다. 실패해도 쓴 글은 남긴다.
    if (!ok) return
    setDraft((now) => (now !== null && tidy(now) === memo ? null : now))
    setJustSaved(true)
    window.clearTimeout(flash.current)
    flash.current = window.setTimeout(() => setJustSaved(false), SAVED_MS)
  }

  function onKeyDown(e: KeyboardEvent) {
    // 한글을 조합하는 중의 키는 입력기의 것이다
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      void commit()
    }
    if (e.key === 'Escape' && draft !== null && tidy(draft) !== saved) {
      e.stopPropagation()
      setDraft(null)
    }
  }

  return (
    <span className="member-memo-box">
      <span className="member-memo-lock" title="나만 보는 메모" aria-hidden="true">
        <svg width="14" height="14" viewBox="0 0 20 20" fill="none">
          <rect x="4" y="9" width="12" height="8.5" rx="2" stroke="currentColor" strokeWidth="1.8" />
          <path d="M6.75 9V6.5a3.25 3.25 0 0 1 6.5 0V9" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      </span>
      <textarea
        ref={box}
        className="member-memo"
        rows={1}
        aria-label={label}
        aria-describedby={length > MEMO_NEAR ? countId : undefined}
        aria-invalid={tooLong || undefined}
        placeholder="나만 보는 메모"
        autoComplete="off"
        enterKeyHint="done"
        value={value}
        onChange={(e) => setDraft(e.target.value)}
        // textarea 는 Tab 으로 들어오면 커서 줄만 드러낸다. 창 안에서 칸 전체를 보인다.
        onFocus={(e) => e.currentTarget.scrollIntoView?.({ block: 'nearest' })}
        onBlur={() => void commit()}
        onKeyDown={onKeyDown}
      />
      {length > MEMO_NEAR && (
        <span id={countId} className={`member-memo-end${tooLong ? ' member-memo-over' : ''}`}>
          {tooLong ? `${MEMO_MAX}자까지` : `${length}/${MEMO_MAX}`}
        </span>
      )}
      {justSaved && (
        <span className="member-memo-end member-memo-saved" aria-hidden="true">
          ✓
        </span>
      )}
      <span className="visually-hidden" role="status">
        {justSaved ? '메모 저장' : ''}
      </span>
    </span>
  )
}
