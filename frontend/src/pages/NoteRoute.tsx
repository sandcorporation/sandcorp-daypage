import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { api, ApiError, failureKind } from '../api/client'
import { useMe } from '../auth/me'
import { NotePage } from '../note/NotePage'
import type { NoteDetail } from '../note/types'
import { blockedKind, ErrorScreen, LoadingScreen, type BlockedKind } from './ErrorScreen'
import { InvitePage } from './InvitePage'
import { fetchPreview, loadFullInvite, type Preview } from './preview'

type State =
  | { kind: 'loading' }
  | { kind: 'invite'; preview: Preview; loggedIn: boolean }
  | { kind: 'note'; note: NoteDetail }
  | { kind: 'missing' }
  | { kind: 'blocked'; reason: BlockedKind; detail: string }
  | { kind: 'error'; failure: 'offline' | 'server' }

export function NoteRoute() {
  const { noteId = '' } = useParams()
  const { me, error: meError, reload } = useMe()
  const [state, setState] = useState<State>({ kind: 'loading' })
  // 커지면 노트를 다시 읽는다
  const [attempt, setAttempt] = useState(0)
  // 다시 시도하는 동안에도 못 불러온 화면을 그대로 둔다(#443-14)
  const [retried, setRetried] = useState<'running' | 'done' | null>(null)
  const retry = useCallback(() => {
    setRetried('running')
    setAttempt((n) => n + 1)
    // 나를 못 불러온 것이면 그것부터. 다 불러온 뒤에 다시 부르면 노트를 두 번 읽는다
    if (meError) void reload().finally(() => setRetried('done'))
  }, [meError, reload])

  useEffect(() => {
    if (!me) return
    let cancelled = false
    const set = (s: State) => {
      if (cancelled) return
      setState(s)
      setRetried((r) => (r === 'running' ? 'done' : r))
    }

    async function load() {
      try {
        if (!me!.authenticated) {
          set({ kind: 'invite', preview: await fetchPreview(noteId), loggedIn: false })
          return
        }
        set({ kind: 'note', note: await api<NoteDetail>(`/api/notes/${noteId}`) })
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return set({ kind: 'missing' })
        const blocked = e instanceof ApiError ? blockedKind(e.code) : null
        if (blocked) return set({ kind: 'blocked', reason: blocked, detail: (e as ApiError).message })
        if (e instanceof ApiError && e.code === 'note_full') {
          // 두 요청 사이에 닫혔으면 정원이 아니라 닫힘을 알린다
          const invite = await loadFullInvite(noteId)
          if (invite.kind === 'invite') return set({ kind: 'invite', preview: invite.preview, loggedIn: true })
          if (invite.kind === 'blocked') return set({ kind: 'blocked', reason: invite.reason, detail: invite.detail })
          return set({ kind: 'error', failure: 'server' })
        }
        set({ kind: 'error', failure: failureKind(e) })
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [me, noteId, attempt])

  const retryProps = { onAction: retry, retrying: retried === 'running', failed: retried === 'done' }
  if (meError) return <ErrorScreen kind={failureKind(meError)} {...retryProps} />
  switch (state.kind) {
    case 'loading':
      return <LoadingScreen />
    case 'missing':
      return <ErrorScreen kind="missing" />
    case 'blocked':
      return <ErrorScreen kind={state.reason} detail={state.detail} />
    case 'error':
      return <ErrorScreen kind={state.failure} {...retryProps} />
    case 'invite':
      return (
        <InvitePage
          noteId={noteId}
          noteName={state.preview.name}
          online={state.preview.online}
          isFull={state.preview.isFull}
          loggedIn={state.loggedIn}
        />
      )
    case 'note':
      return <NotePage key={state.note.id} initial={state.note} />
  }
}
