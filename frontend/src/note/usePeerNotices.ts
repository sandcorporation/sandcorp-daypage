import { useEffect, useRef } from 'react'
import { uniquePeople } from './usePresence'
import type { Peer } from './types'

/** 연결이 맞춰진 뒤 이 시간(ms) 동안 보이는 사람들은 이미 있던 사람으로 본다(들어온 알림으로 읽지 않는다) */
export const SETTLE_MS = 1500

/** 이전과 지금의 닉네임 목록에서 들어온 사람과 나간 사람 */
export function peerChanges(before: ReadonlySet<string>, now: ReadonlySet<string>): { joined: string[]; left: string[] } {
  return {
    joined: [...now].filter((n) => !before.has(n)),
    left: [...before].filter((n) => !now.has(n)),
  }
}

/** 화면 낭독기에 읽어 줄 글. 참여자가 들어오고 나간 것만 알린다(그리기·커서는 알리지 않는다). */
export function peerNotices(change: { joined: string[]; left: string[] }): string[] {
  const names = (list: string[]) => list.map((n) => `${n}님`).join(', ')
  return [
    ...(change.joined.length > 0 ? [`${names(change.joined)}이 들어왔어요`] : []),
    ...(change.left.length > 0 ? [`${names(change.left)}이 나갔어요`] : []),
  ]
}

/**
 * 다른 참여자의 입장·나감을 role=status 영역에 알린다. 내 다른 탭은 세지 않고, 같은 사람이 여러 탭이어도 한 사람이다.
 * 연결이 막 맞춰질 때 한꺼번에 오는 이미 있던 사람들은 알리지 않는다.
 */
export function usePeerNotices(peers: Peer[], myNickname: string, synced: boolean, announce: (text: string) => void) {
  const known = useRef<ReadonlySet<string> | null>(null)
  const settled = useRef(false)
  useEffect(() => {
    settled.current = false
    if (!synced) return
    const timer = window.setTimeout(() => {
      settled.current = true
    }, SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [synced])
  useEffect(() => {
    const now = new Set(uniquePeople(peers, myNickname).map((p) => p.nickname))
    const before = known.current
    known.current = now
    if (!before || !settled.current) return
    const notices = peerNotices(peerChanges(before, now))
    if (notices.length > 0) announce(notices.join('. '))
  }, [peers, myNickname, announce])
}
