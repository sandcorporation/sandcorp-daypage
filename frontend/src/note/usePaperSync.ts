import { useState, useSyncExternalStore } from 'react'
import { api } from '../api/client'
import { createPaperSync } from './paperSync'

/** 노트 종이: 보이는 종이와 바꾸기·알림 받기(규칙은 paperSync.ts). 화면 하나가 노트 하나를 맡는다(NotePage의 `useState(initial)`과 같다). */
export function usePaperSync(noteId: string, initial: unknown) {
  const [sync] = useState(() =>
    createPaperSync({
      initial,
      // 참여하지 않는 조회: 그 사이 나간 사람이 이 읽기로 다시 참여자가 되면 안 된다(#404)
      fetchPaper: async () => (await api<{ paper?: unknown }>(`/api/notes/${encodeURIComponent(noteId)}?join=false`)).paper,
      savePaper: (change) =>
        api<unknown>(`/api/notes/${encodeURIComponent(noteId)}/paper`, { method: 'PATCH', body: JSON.stringify(change) }),
    }),
  )
  const state = useSyncExternalStore(sync.subscribe, sync.getState)
  return { paper: state.shown, sync }
}
