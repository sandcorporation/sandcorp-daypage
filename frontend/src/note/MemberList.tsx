import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { api, ApiError } from '../api/client'
import { MemberMemo } from './MemberMemo'
import { colorName } from './people'

type Member = { id: number; nickname: string; color: string; isOwner: boolean; lastVisitedAt: string; memo: string }
type Kicked = { id: number; nickname: string; color: string | null; at: string; memo: string }
type Members = { members: Member[]; kicked: Kicked[] }

const LOAD_FAILED = '참여자를 불러오지 못했어요'

/** 화면이 바뀐 뒤 초점을 둘 자리(data-focus-key). 없으면 목록 제목에 둔다. */
type FocusKey = 'title' | 'kicked-title' | 'confirm' | `kick:${number}` | `allow:${number}`

type Props = {
  noteId: string
  /** 실시간 참여 수. 바뀌면 목록을 다시 읽는다 */
  memberCount: number
  /** 노트 머리말 알림을 받을 때마다 커진다. 참여 수가 그대로여도(다시 허용) 목록을 다시 읽는다 */
  infoSeq?: number
  /** 성공한 일을 알린다. 목록을 닫아도 읽히게 부르는 쪽의 알림 자리를 쓴다 */
  onNotice: (text: string) => void
  /** 지금 접속해 있는 사람의 닉네임(나 포함). 있으면 그 줄에 「접속 중」을 보인다 */
  online?: readonly string[]
}

/**
 * 만든 사람이 보는 참여자 목록. 줄마다 자기만 보는 메모를 붙인다(#435). 참여자를 내보내면 접속해 있어도 바로 나가고, 다시 허용할 때까지 들어오지 못한다.
 * 내보내기는 한 번 더 확인한다. 성공한 뒤 초점은 제목에 둔다: 다음 사람의 단추에 두면 Enter 연타가 그 사람까지 건드린다(#433).
 */
export function MemberList({ noteId, memberCount, infoSeq, onNotice, online }: Props) {
  const [data, setData] = useState<Members | null>(null)
  const [confirming, setConfirming] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  // from이 있으면(요청 뒤) 초점이 아직 그 단추나 body에 있을 때만 옮긴다
  const pendingFocus = useRef<{ key: FocusKey; from?: Element | null } | null>(null)
  const helpId = useId()
  // 다시 읽기가 겹치면 늦게 온 옛 응답을 버린다
  const asked = useRef(0)
  const applied = useRef(0)
  // 다시 읽기 직전에 목록 안에서 초점을 쥐고 있던 것. 그 줄이 사라지면 제목으로 옮긴다.
  const held = useRef<Element | null>(null)
  // 내보내기·다시 허용 중의 초점은 act가 정한다
  const acting = useRef(false)

  useEffect(() => {
    const el = held.current
    held.current = null
    if (el && !el.isConnected && document.activeElement === document.body)
      listRef.current?.querySelector<HTMLElement>('[data-focus-key="title"]')?.focus()
  }, [data, confirming])

  useEffect(() => {
    const pending = pendingFocus.current
    // 요청하는 동안에는 단추가 disabled라 초점을 받지 못한다
    if (!pending || busy) return
    pendingFocus.current = null
    const active = document.activeElement
    if (pending.from !== undefined && active !== document.body && active !== pending.from) return
    const find = (key: FocusKey) => listRef.current?.querySelector<HTMLElement>(`[data-focus-key="${key}"]`)
    const target = find(pending.key) ?? find('title')
    target?.focus()
  })

  function showConfirm(id: number) {
    pendingFocus.current = { key: 'confirm' }
    setConfirming(id)
  }

  const cancelConfirm = useCallback((id: number) => {
    pendingFocus.current = { key: `kick:${id}` }
    setConfirming(null)
  }, [])

  // 확인 단계의 Escape는 확인만 거둔다. 팝오버를 닫는 window 듣개(useDismiss)보다 먼저 잡고 멈춘다.
  useEffect(() => {
    if (confirming === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const popover = listRef.current?.closest('[role="dialog"]') ?? listRef.current
      const active = document.activeElement
      if (active !== document.body && !popover?.contains(active)) return
      e.stopPropagation()
      if (!busy) cancelConfirm(confirming)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [confirming, busy, cancelConfirm])

  // 초점이나 누르기가 그 사람 줄 밖으로 가면 확인 상태를 거둔다(#443-24).
  // 누르는 중의 초점 이동은 거르고 click 에서 거둔다: 먼저 거두면 목록이 당겨져 누른 단추를 놓친다.
  // 누르는 중은 pointerup 이 아니라 click 까지다: 터치는 pointerup 뒤에 초점이 온다(#451).
  // click 없이 끝난 누르기(끌어서 벗어남)는 다음 키 입력이 거둔다.
  useEffect(() => {
    if (confirming === null || busy) return
    const row = listRef.current?.querySelector(`[data-member="${confirming}"]`)
    if (!row) return
    // 경고가 목록 아래로 가려지지 않게 드러낸다
    row.querySelector('.member-help')?.scrollIntoView?.({ block: 'nearest' })
    let pressing = false
    const press = () => void (pressing = true)
    const release = () => void (pressing = false)
    // 방금 다른 사람의 확인으로 넘어갔으면 그대로 둔다
    const dismiss = () => setConfirming((now) => (now === confirming ? null : now))
    const onFocus = (e: FocusEvent) => {
      const target = e.target as Node
      // 팝오버처럼 줄을 품은 것으로 가는 초점은 줄 안을 누른 것일 수 있다(단추가 초점을 안 받는 브라우저)
      if (!pressing && !row.contains(target) && !target.contains(row)) dismiss()
    }
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node
      // 이 줄을 연 누르기의 단추는 이미 화면에 없다
      if (target.isConnected && !row.contains(target)) dismiss()
    }
    document.addEventListener('focusin', onFocus)
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('pointercancel', release, true)
    window.addEventListener('click', release, true)
    window.addEventListener('keydown', release, true)
    window.addEventListener('click', onClick)
    return () => {
      document.removeEventListener('focusin', onFocus)
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('pointercancel', release, true)
      window.removeEventListener('click', release, true)
      window.removeEventListener('keydown', release, true)
      window.removeEventListener('click', onClick)
    }
  }, [confirming, busy])

  const load = useCallback(async () => {
    const turn = ++asked.current
    try {
      const next = await api<Members>(`/api/notes/${noteId}/members`)
      if (turn < applied.current) return
      applied.current = turn
      const active = document.activeElement
      held.current = !acting.current && listRef.current?.contains(active) ? active : null
      setData(next)
      // 확인하던 사람이 그사이 나갔으면 확인 단계를 거둔다
      setConfirming((id) => (next.members.some((m) => m.id === id) ? id : null))
      setError((e) => (e === LOAD_FAILED ? null : e))
    } catch {
      if (turn >= applied.current) setError(LOAD_FAILED)
    }
  }, [noteId])

  useEffect(() => {
    void load()
  }, [load, memberCount, infoSeq])

  /** done은 성공했다고 알릴 글, next는 성공한 뒤 초점을 둘 자리. 실패하면 누른 단추에 남긴다. */
  async function act<T>(run: () => Promise<T>, done: string | ((result: T) => string), next: FocusKey) {
    const from = document.activeElement
    const own = from?.getAttribute('data-focus-key') as FocusKey | null | undefined
    acting.current = true
    setBusy(true)
    setError(null)
    try {
      const result = await run()
      onNotice(typeof done === 'function' ? done(result) : done)
      await load()
      setConfirming(null)
      pendingFocus.current = { key: next, from }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '바꾸지 못했어요')
      if (own) pendingFocus.current = { key: own, from }
    } finally {
      acting.current = false
      setBusy(false)
    }
  }

  async function saveMemo(id: number, memo: string) {
    setError(null)
    try {
      await api(`/api/notes/${noteId}/members/${id}/memo`, { method: 'PUT', body: JSON.stringify({ memo }) })
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '메모를 저장하지 못했어요')
      return false
    }
    // 다시 읽으면 저장 전에 보낸 늦은 응답은 버려진다
    await load()
    return true
  }

  if (!data) return <p className="member-help">{error ?? '참여자를 불러오는 중…'}</p>
  return (
    <div className="member-list" ref={listRef}>
      <p className="member-list-title" data-focus-key="title" tabIndex={-1}>
        참여자 {data.members.length}명
      </p>
      <ul>
        {data.members.map((m) => (
          <li key={m.id} className="member-row" data-member={m.id}>
            <span className="member-dot" style={{ background: m.color }} aria-hidden="true" />
            <span className="member-name">
              {m.nickname}
              {m.isOwner && <span className="member-tag">만든 사람</span>}
              {/* 색 동그라미만으로는 색을 못 보는 사람이 구분할 수 없다: 색 이름을 눈에도 보인다(#425-16) */}
              {colorName(m.color) && (
                <span className="member-tag">
                  <span className="visually-hidden">, </span>
                  {colorName(m.color)}
                </span>
              )}
              {online?.includes(m.nickname) && (
                <span className="member-online" title="접속 중">
                  <span className="member-online-dot" aria-hidden="true" />
                  <span className="visually-hidden">, 접속 중</span>
                </span>
              )}
            </span>
            {!m.isOwner &&
              (confirming === m.id ? (
                <span className="member-confirm">
                  <button
                    type="button"
                    className="member-kick danger"
                    aria-label={`${m.nickname} 내보내기 확인`}
                    aria-describedby={helpId}
                    data-focus-key="confirm"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        () => api(`/api/notes/${noteId}/members/${m.id}/kick`, { method: 'POST' }),
                        `${m.nickname}님을 내보냈어요`,
                        'title',
                      )
                    }
                  >
                    내보내기 확인
                  </button>
                  <button type="button" className="member-kick" onClick={() => cancelConfirm(m.id)}>
                    취소
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="member-kick"
                  aria-label={`${m.nickname} 내보내기`}
                  data-focus-key={`kick:${m.id}`}
                  onClick={() => showConfirm(m.id)}
                >
                  내보내기
                </button>
              ))}
            {confirming === m.id && (
              <p id={helpId} className="member-help">
                내보내면 바로 나가고, 다시 허용할 때까지 이 노트에 들어오지 못해요.
              </p>
            )}
            {!m.isOwner && (
              <MemberMemo label={`${m.nickname} 메모(나만 봄)`} saved={m.memo} onSave={(memo) => saveMemo(m.id, memo)} />
            )}
          </li>
        ))}
      </ul>
      <p className="member-list-title" data-focus-key="kicked-title" tabIndex={-1}>
        내보낸 사람
      </p>
      {data.kicked.length === 0 ? (
        <p className="member-help">내보낸 사람이 없어요.</p>
      ) : (
        <ul>
          {data.kicked.map((k) => (
            <li key={k.id} className="member-row">
              <span className="member-dot" style={{ background: k.color ?? 'var(--line)' }} aria-hidden="true" />
              <span className="member-name muted">{k.nickname}</span>
              <button
                type="button"
                className="member-kick"
                aria-label={`${k.nickname}${k.memo ? `(${k.memo})` : ''} 다시 허용`}
                data-focus-key={`allow:${k.id}`}
                disabled={busy}
                onClick={() =>
                  void act(
                    // 참여자로 되돌리지 못해 메모가 지워졌을 때만 본문이 온다(그 밖에는 204)
                    () => api<{ memoLost?: boolean } | undefined>(`/api/notes/${noteId}/kicked/${k.id}`, { method: 'DELETE' }),
                    (res) => `${k.nickname}님을 다시 허용했어요${res?.memoLost ? ' · 메모는 지워졌어요' : ''}`,
                    'kicked-title',
                  )
                }
              >
                다시 허용
              </button>
              {/* 누구를 다시 들일지 고르는 자리라 만든 사람의 메모를 그대로 보인다(#440) */}
              {k.memo && <span className="member-memo member-memo-text">{k.memo}</span>}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="member-help" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
