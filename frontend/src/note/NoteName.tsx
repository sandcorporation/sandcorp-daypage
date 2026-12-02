import { useEffect, useRef, useState, type KeyboardEvent } from 'react'

/** 이름을 눌러 고칠 수 있다는 표시(연필) */
function Pencil() {
  return (
    <svg className="note-name-pencil" width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M4 16l1-4 8.5-8.5a1.8 1.8 0 012.5 2.5L7.5 14.5 4 16z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  )
}


type Props = {
  name: string
  editable: boolean
  onRename: (name: string) => Promise<void>
}

/** 노트 이름. 만든 사람은 눌러서 바로 고칠 수 있다. */
export function NoteName({ name, editable, onRename }: Props) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const buttonRef = useRef<HTMLButtonElement>(null)
  // 키보드로 닫았을 때만 이름 단추로 돌아간다(다른 곳을 눌러 닫으면 누른 자리에 둔다).
  const refocus = useRef(false)
  useEffect(() => {
    if (editing || !refocus.current) return
    refocus.current = false
    buttonRef.current?.focus()
  }, [editing])

  const inputRef = useRef<HTMLInputElement>(null)
  // 이름 칸 밖을 누르면 그 누름은 편집을 끝내는 데만 쓴다: 종이를 눌러 끝낼 때 점이 찍히지 않게 누름을 여기서 거둔다
  const latest = useRef({ draft, name, onRename })
  useEffect(() => {
    latest.current = { draft, name, onRename }
  })
  useEffect(() => {
    if (!editing) return
    const onDown = (e: PointerEvent) => {
      const input = inputRef.current
      if (!input || (e.target instanceof Node && input.contains(e.target))) return
      // 단추·링크를 누른 것은 그 단추가 일하게 둔다(초점이 옮겨 가며 저장된다). 지면 같은 빈 곳의 누름만 거둔다
      if (e.target instanceof Element && e.target.closest('button, a, input, select, textarea, [role="button"]')) return
      e.preventDefault()
      e.stopPropagation()
      setEditing(false)
      const { draft: text, name: current, onRename: rename } = latest.current
      if (text.trim() !== current) void rename(text)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [editing])

  if (!editable) return <span className="note-name" title={name}>{name}</span>

  if (!editing) {
    return (
      <button
        ref={buttonRef}
        type="button"
        className="note-name note-name-btn"
        // 폭이 좁으면 이름이 …로 잘린다. 마우스에는 전체 이름을 툴팁으로 보인다
        title={name}
        onClick={() => {
          setDraft(name)
          setEditing(true)
        }}
        aria-label={`노트 이름 바꾸기: ${name}`}
      >
        <span className="note-name-text">{name}</span>
        <Pencil />
      </button>
    )
  }

  async function commit() {
    setEditing(false)
    if (draft.trim() !== name) await onRename(draft)
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      refocus.current = true
      void commit()
    }
    if (e.key === 'Escape') {
      refocus.current = true
      setEditing(false)
    }
  }

  return (
    <input
      ref={inputRef}
      className="note-name note-name-input"
      aria-label="노트 이름"
      value={draft}
      maxLength={60}
      autoFocus
      // 이름 칸을 열면 기존 글이 선택돼 바로 덮어쓸 수 있다(터치에는 Ctrl+A 가 없다)
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={onKeyDown}
    />
  )
}
