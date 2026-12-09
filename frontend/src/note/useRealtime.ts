import * as decoding from 'lib0/decoding'
import { useCallback, useEffect, useRef, useState } from 'react'
import { WebsocketProvider } from 'y-websocket'
import * as Y from 'yjs'
import { takePendingEdits } from '../page/pendingEdits'
import { CARRY_START, carryAfter, editCount, type Carry, type CarryEvent } from './carry'
import { DRAIN_MAX_MS, RETIRE_MAX_MS, rollAfter, type RollEvent, type RollPhase } from './rollover'

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline'

/** 서버가 연결을 닫는 이유(consumers.py와 같은 값). */
export const CLOSE = {
  unauthorized: 4401,
  notFound: 4404,
  notToday: 4409,
  crowded: 4429,
  /** 서비스 수용 인원이 찼고 대기열도 가득 참 */
  full: 4430,
  /** 대기자에게 자리를 돌리려고 자리 비움인 사람을 내보냄 */
  away: 4408,
  /** 운영자가 정지한 사용자 */
  suspended: 4403,
  /** 운영자가 닫은 노트 */
  closed: 4410,
  /** 노트를 만든 사람이 내보낸 참여자 */
  kicked: 4411,
  left: 4412,
} as const

/** 서버 전용 메시지 종류(consumers.py의 MESSAGE_PAGE_ROLLED) */
export const MESSAGE_PAGE_ROLLED = 100
/** 수용 인원이 차 대기열에 섰다: {type: 'queued', position} (consumers.py의 MESSAGE_QUEUED) */
export const MESSAGE_QUEUED = 101
/** 노트 색이 바뀜: {type: 'note_colors', colors} (consumers.py의 MESSAGE_NOTE_COLORS) */
export const MESSAGE_NOTE_COLORS = 102
/** 노트 종이가 바뀜: {type: 'note_paper', paper, snapshot?} (consumers.py의 MESSAGE_NOTE_PAPER). snapshot은 (재)접속 때 한 번 오는 현재 종이다 */
export const MESSAGE_NOTE_PAPER = 103
/** 장의 봉인 예정이 바뀜(주인이 봉인 시각을 바꿈): {type: 'note_page', key, dueAt, sealHour} (MESSAGE_NOTE_PAGE) */
export const MESSAGE_NOTE_PAGE = 104

/**
 * 노트 머리말이 바뀜(이름 변경·새 참여·내보내기·다시 허용·정원 변경): {type: 'note_info', name, memberCount, memberLimit, seq}
 * (MESSAGE_NOTE_INFO). 접속해 노트 그룹에 들 때도 한 번 온다. seq는 서버가 읽은 순서대로 커지는 판이다.
 */
export const MESSAGE_NOTE_INFO = 105

/**
 * 장이 바뀌는 순간 보낸 편집 중 새 장으로 옮기지 못해 버린 것: {type: 'edits_lost', count} (MESSAGE_EDITS_LOST, #268).
 * 그 편집을 보낸 연결에만 온다. 교체 알림보다 먼저 오거나, 교체 뒤 서버가 옛 연결을 닫기 전에 온다(#278, rollover.ts).
 */
export const MESSAGE_EDITS_LOST = 106

/** 받아 쓴 판보다 작거나 같은 머리말 알림은 늦게 도착한 낡은 값이다(#222). 판이 없으면(옛 서버) 받는다. */
export function isNewerInfo(lastSeq: number, seq: number | undefined): boolean {
  return seq === undefined || seq > lastSeq
}

export type NoteInfo = { name: string; memberCount: number; memberLimit: number | null }

export type NotePageChange = { key: string; dueAt: string; sealHour: number }

/** 다시 연결해도 소용없는 이유. full·away는 사람이 다시 시도할 때까지 접속하지 않는다. */
export type FatalReason = 'unauthorized' | 'notFound' | 'crowded' | 'full' | 'away' | 'closed' | 'suspended' | 'kicked' | 'left'

const FATAL_CODES: Record<number, FatalReason> = {
  [CLOSE.unauthorized]: 'unauthorized',
  [CLOSE.notFound]: 'notFound',
  [CLOSE.crowded]: 'crowded',
  [CLOSE.full]: 'full',
  [CLOSE.away]: 'away',
  [CLOSE.suspended]: 'suspended',
  [CLOSE.closed]: 'closed',
  [CLOSE.kicked]: 'kicked',
  [CLOSE.left]: 'left',
}

type Options = {
  noteId: string
  /** 붙을 장의 키(`2026-10-21`, `2026-10-21-2`) */
  pageKey: string
  doc: Y.Doc
  /** 오늘 장이 아니라며 닫혔을 때(자정이 지났거나 봉인됨) */
  onNotToday: () => void
  /** 다시 연결해도 소용없는 이유로 닫혔을 때 */
  onFatal: (reason: FatalReason) => void
  /** 노트 색이 바뀌었을 때(누가 더하거나 뺐다) */
  onNoteColors?: (colors: string[]) => void
  /** 노트 종이가 바뀜(누가 바꿨든) */
  onNotePaper?: (paper: unknown, snapshot: boolean) => void
  /** 장의 봉인 예정 시각이 바뀜(주인이 봉인 시각을 바꿈) */
  onNotePage?: (change: NotePageChange) => void
  /** 장이 바뀌는 순간 내 편집 중 count개를 옮기지 못해 버렸다(서버가 버렸거나, 옛 연결이 닫힌 뒤 옛 문서에 했다) */
  onEditsLost?: (count: number) => void
  /** 노트 이름·참여 수·정원이 바뀜(누가 바꿨든, 누가 들어왔든) */
  onNoteInfo?: (info: NoteInfo) => void
}

/** 장 교체로 다시 붙는 데 이보다 오래 걸리면 지금 연결 상태를 그대로 보인다 */
const SWITCH_GRACE_MS = 10_000

/**
 * 맞춰진 연결에서 이만큼 아무것도 받지 못하면 소켓이 말없이 죽었다고 보고 새로 붙는다(#258). 서버는 보낼 것이
 * 없어도 consumers.KEEPALIVE_EVERY(10초)마다 빈 커서를 보내니, 그 한 번을 놓칠 여유 5초를 더했다. y-websocket은
 * 30초(바꿀 수 없는 상수 messageReconnectTimeout)를 기다려 그동안 칩이 「실시간 연결됨」으로 남는다.
 */
export const SILENT_AFTER_MS = 15_000

/** 한 장 문서의 다시 연결 장부(#312, carry.ts). 장(문서)이 바뀌면 새로 연다. 물러나는 옛 연결도 같은 장부를 쓴다. */
type Ledger = {
  doc: Y.Doc
  state: Carry
  /**
   * 지금 provider가 서버와 맞춰졌고 그 뒤 offline 사건이 없었다(이때 한 편집은 그 연결이 바로 보낸다).
   * 거짓인 동안 센 편집도 서버가 받았다고 답하면 거둔다(`confirmedAll`, #443-5).
   */
  live: boolean
  /** 물러나는 옛 연결을 놓는 함수들. 새 연결이 맞춰지면 모두 부른다. */
  retirees: Set<() => void>
}

export function wsBaseUrl(noteId: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}/ws/notes/${noteId}/pages`
}

export function useRealtime({
  noteId,
  pageKey,
  doc,
  onNotToday,
  onFatal,
  onNoteColors,
  onNotePaper,
  onNotePage,
  onNoteInfo,
  onEditsLost,
}: Options) {
  const [provider, setProvider] = useState<WebsocketProvider | null>(null)
  const [status, setStatus] = useState<ConnectionStatus>('connecting')
  const [synced, setSynced] = useState(false)
  // 대기열 순번(1부터). 대기 중이 아니면 null
  const [queuePosition, setQueuePosition] = useState<number | null>(null)
  // 네트워크가 돌아오면 provider를 새로 만든다. 끊겼던 소켓은 닫기 핸드셰이크가 끝나지 않아
  // 기존 provider로는 한참 동안 다시 붙지 못한다.
  const [generation, setGeneration] = useState(0)
  // 새 장으로 바뀌어 일부러 다시 붙는 중(#212). 화면은 이 동안 연결이 끊긴 것으로 보이지 않는다.
  const [switching, setSwitching] = useState(false)
  const switchTimer = useRef<number | undefined>(undefined)
  /** 맞춰진 연결이 있었고 그 뒤로 진짜 끊김이 없었다. 이럴 때만 교체를 조용히 넘긴다. */
  const healthy = useRef(false)
  const connectedKey = useRef(pageKey)
  /** 한 번 연결됐던 장. 같은 장에 새로 붙는 연결(provider)이 「처음 연결 중」으로 돌아가지 않게 한다(#443) */
  const connectedPage = useRef<string | null>(null)
  // 장이 바뀌는 render에서 놓지 않은 끌기를 걷는다: effect 때는 앞 장의 손잡이가 이미 사라진 뒤다(#280)
  const shownKey = useRef(pageKey)
  const dropped = useRef(0)
  if (shownKey.current !== pageKey) {
    shownKey.current = pageKey
    dropped.current += takePendingEdits()
  }
  /** 마지막으로 받아 쓴 머리말의 판. 판은 서버 전체에서 커지므로 다시 연결해도 이어 쓴다. */
  const infoSeq = useRef(0)
  const ledger = useRef<Ledger>({ doc, state: CARRY_START, live: false, retirees: new Set() })
  if (ledger.current.doc !== doc) ledger.current = { doc, state: CARRY_START, live: false, retirees: new Set() }
  // 정리(cleanup) 때 그 까닭을 가린다: 같은 장·같은 문서에서 세대만 바뀌었으면 다시 붙기다
  const latest = useRef({ noteId, pageKey, doc, generation })
  latest.current = { noteId, pageKey, doc, generation }
  const onEditsLostRef = useRef(onEditsLost)
  onEditsLostRef.current = onEditsLost

  const startSwitch = useCallback(() => {
    if (!healthy.current) return
    setSwitching(true)
    window.clearTimeout(switchTimer.current)
    switchTimer.current = window.setTimeout(() => {
      healthy.current = false
      setSwitching(false)
    }, SWITCH_GRACE_MS)
  }, [])
  const endSwitch = useCallback(() => {
    window.clearTimeout(switchTimer.current)
    switchTimer.current = undefined
    setSwitching(false)
  }, [])
  const loseConnection = useCallback(() => {
    healthy.current = false
    endSwitch()
  }, [endSwitch])
  /** 장이 바뀐 줄 알았는데 새 장을 얻지 못했다: 끊긴 상태를 그대로 보인다 */
  const abandonSwitch = useCallback(() => {
    if (switchTimer.current !== undefined) loseConnection()
  }, [loseConnection])
  useEffect(() => () => window.clearTimeout(switchTimer.current), [])

  // 맞춰진 연결 없이 한 내 편집을 동작 하나씩 적는다(carry.ts). 남이 보낸 것(provider가 적용)은 local이 아니다.
  useEffect(() => {
    const book = ledger.current
    const onTransaction = (tr: Y.Transaction) => {
      if (!tr.local) return
      if (editCount(tr) === 0) return
      const next = carryAfter(book.state, { type: 'edit', live: book.live })
      book.state = next.state
      if (next.lost > 0) onEditsLostRef.current?.(next.lost)
    }
    doc.on('afterTransaction', onTransaction)
    return () => doc.off('afterTransaction', onTransaction)
  }, [doc])

  useEffect(() => {
    // 같은 브라우저의 다른 탭과 직접 주고받지 않고 항상 서버를 거친다(서버가 봉인·권한을 판단).
    const p = new WebsocketProvider(wsBaseUrl(noteId), pageKey, doc, { disableBc: true, maxBackoffTime: 5000 })
    const here = `${noteId}/${pageKey}`
    const again = () => connectedPage.current === here
    const book = ledger.current
    book.live = false
    const tell = (event: CarryEvent) => {
      const next = carryAfter(book.state, event)
      book.state = next.state
      if (next.lost > 0) onEditsLost?.(next.lost)
    }
    // 지금 소켓이 서버와 맞춰졌는지. 맞춘 뒤의 4409는 서버가 그 연결로 받은 것을 센 뒤 닫은 것이고, 맞추기 전의 4409는
    // 다시 붙자마자 거절된 것이라 끊긴 동안의 편집이 서버에 닿지 못했다(#312).
    let syncedHere = false
    // 장 교체 때 이 연결이 할 일(rollover.ts). live가 아니면 서버가 이 장을 닫겠다고 했다: 뒤따르는 끊김은 장애가 아니다.
    let phase: RollPhase = 'live'
    let drainTimer: number | undefined
    const step = (event: RollEvent) => {
      const was = phase
      const next = rollAfter(phase, event)
      phase = next.phase
      if (next.lost > 0) onEditsLost?.(next.lost)
      if (was === 'retiring' && phase !== 'retiring') {
        window.clearTimeout(drainTimer)
        book.retirees.delete(retired)
        tell({ type: 'retired' })
      }
      if (phase === 'draining' && was !== 'draining') {
        window.clearTimeout(drainTimer)
        drainTimer = window.setTimeout(() => step({ type: 'closed' }), DRAIN_MAX_MS)
      }
      if (next.destroy) finish()
    }
    const retired = () => step({ type: 'retired' })
    // 옛 연결이 닫힌 뒤 옛 문서에 한 편집은 보낼 길이 없어 센다. 남이 보낸 것(provider가 적용)은 세지 않는다.
    const onDocUpdate = (_update: Uint8Array, origin: unknown) => {
      if (origin !== p) step({ type: 'edit' })
    }
    doc.on('update', onDocUpdate)
    const finish = () => {
      window.clearTimeout(drainTimer)
      p.off('connection-close', onClose)
      p.destroy()
      if (phase !== 'closed') doc.off('update', onDocUpdate)
    }
    const roll = () => {
      step({ type: 'rolled' })
      p.shouldConnect = false
      startSwitch()
      onNotToday()
    }
    if (connectedKey.current !== pageKey) {
      connectedKey.current = pageKey
      startSwitch()
    }
    // 자정 교체 알림: 새 날짜의 빈 장으로 옮겨 간다.
    p.messageHandlers[MESSAGE_PAGE_ROLLED] = (_encoder, decoder) => {
      const msg = JSON.parse(decoding.readVarString(decoder)) as { type: string; key: string }
      if (msg.type !== 'page_rolled') return
      // 서버는 이 연결로 받은 편집을 옛 장에 넣거나 옮기거나 106으로 센다
      tell({ type: 'rolled' })
      if (phase === 'live' || phase === 'retiring') roll()
    }
    // 대기열 순번. 차례가 오면 서버가 같은 연결로 sync를 보내고, sync를 받으면 대기를 거둔다.
    p.messageHandlers[MESSAGE_QUEUED] = (_encoder, decoder) => {
      const msg = JSON.parse(decoding.readVarString(decoder)) as { type: string; position: number }
      if (msg.type !== 'queued') return
      loseConnection()
      setQueuePosition(msg.position)
    }
    p.messageHandlers[MESSAGE_NOTE_COLORS] = (_encoder, decoder) => {
      const msg = JSON.parse(decoding.readVarString(decoder)) as { type: string; colors: string[] }
      if (msg.type === 'note_colors') onNoteColors?.(msg.colors)
    }
    p.messageHandlers[MESSAGE_NOTE_PAPER] = (_encoder, decoder) => {
      const msg = JSON.parse(decoding.readVarString(decoder)) as { type: string; paper: unknown; snapshot?: boolean }
      if (msg.type === 'note_paper') onNotePaper?.(msg.paper, msg.snapshot === true)
    }
    p.messageHandlers[MESSAGE_NOTE_PAGE] = (_encoder, decoder) => {
      const msg = JSON.parse(decoding.readVarString(decoder)) as { type: string } & NotePageChange
      if (msg.type === 'note_page') onNotePage?.({ key: msg.key, dueAt: msg.dueAt, sealHour: msg.sealHour })
    }
    p.messageHandlers[MESSAGE_EDITS_LOST] = (_encoder, decoder) => {
      const msg = JSON.parse(decoding.readVarString(decoder)) as { type: string; count: number }
      if (msg.type === 'edits_lost' && msg.count > 0) step({ type: 'lost', count: msg.count })
    }
    p.messageHandlers[MESSAGE_NOTE_INFO] = (_encoder, decoder) => {
      const msg = JSON.parse(decoding.readVarString(decoder)) as { type: string; seq?: number } & NoteInfo
      if (msg.type !== 'note_info' || !isNewerInfo(infoSeq.current, msg.seq)) return
      if (msg.seq !== undefined) infoSeq.current = msg.seq
      onNoteInfo?.({ name: msg.name, memberCount: msg.memberCount, memberLimit: msg.memberLimit })
    }
    setProvider(p)
    setSynced(false)
    setQueuePosition(null)
    setStatus(generation > 0 || again() ? 'reconnecting' : 'connecting')

    const onStatus = ({ status: s }: { status: 'connected' | 'disconnected' | 'connecting' }) => {
      if (s === 'connected') {
        connectedPage.current = here
        setStatus('connected')
      } else if (s === 'connecting') {
        syncedHere = false
        book.live = false
        setStatus(again() ? 'reconnecting' : 'connecting')
      } else {
        syncedHere = false
        book.live = false
        if (phase === 'live') loseConnection()
        setStatus(navigator.onLine ? 'reconnecting' : 'offline')
      }
    }
    const onSync = (isSynced: boolean) => {
      setSynced(isSynced)
      syncedHere = isSynced
      book.live = isSynced
      if (!isSynced) return
      healthy.current = true
      endSwitch()
      setQueuePosition(null)
      // 끊긴 동안의 편집은 이 연결이 sync로 보냈다. 물러나던 옛 연결은 더 기다릴 것이 없다.
      tell({ type: 'synced' })
      for (const retire of [...book.retirees]) retire()
    }
    function onClose(event: CloseEvent | null) {
      const code = event?.code
      if (code === CLOSE.notToday) tell({ type: syncedHere ? 'rolled' : 'refused' })
      if (phase !== 'live') {
        // 교체 뒤(또는 물러나던) 옛 연결이 닫혔다. 화면이 아직 옛 장이면 새 장을 다시 찾는다.
        if ((phase === 'rolled' || phase === 'retiring') && code === CLOSE.notToday) onNotToday()
        step({ type: 'closed' })
      } else if (code === CLOSE.notToday) {
        roll()
        step({ type: 'closed' })
      } else if (code !== undefined && FATAL_CODES[code]) {
        loseConnection()
        p.shouldConnect = false
        setQueuePosition(null)
        onFatal(FATAL_CODES[code])
      }
    }
    const onOffline = () => {
      book.live = false
      loseConnection()
      setStatus('offline')
    }
    const onOnline = () => {
      if (p.shouldConnect) setGeneration((g) => g + 1)
    }

    // 대기열에서는(맞추기 전) 서버가 빈 커서를 보내지 않으니 맞춰진 연결만 본다
    const watchdog = window.setInterval(() => {
      if (phase === 'live' && p.wsconnected && p.synced && Date.now() - p.wsLastMessageReceived > SILENT_AFTER_MS) {
        loseConnection()
        setGeneration((g) => g + 1)
      }
    }, 1_000)

    p.on('status', onStatus)
    p.on('sync', onSync)
    p.on('connection-close', onClose)
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)
    return () => {
      window.clearInterval(watchdog)
      p.off('status', onStatus)
      p.off('sync', onSync)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
      setProvider(null)
      book.live = false
      const now = latest.current
      if (now.noteId === noteId && now.pageKey === pageKey && now.doc === doc && now.generation !== generation) {
        // 같은 장에 다시 붙는다(#312). 소켓이 열려 있으면 끊긴 동안의 편집이 이 연결로 서버에 닿고 100·106이 올 수 있어
        // 바로 닫지 않고 물러나게 둔다. 새 연결이 맞춰지거나, 서버가 닫거나, RETIRE_MAX_MS가 지나면 놓는다.
        step({ type: 'replaced', open: p.wsconnected })
        if (phase === 'retiring') {
          p.shouldConnect = false
          book.retirees.add(retired)
          tell({ type: 'retire' })
          drainTimer = window.setTimeout(retired, RETIRE_MAX_MS)
        }
        return
      }
      // 교체 알림을 받은 연결은 서버가 닫을 때까지 두어 늦은 편집을 보내고 버린 수를 받는다(#278). 그 밖에는 바로 닫는다.
      const pending = dropped.current
      dropped.current = 0
      step({ type: 'switched', pending })
    }
    // 콜백은 바뀌어도 다시 연결하지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId, pageKey, doc, generation])

  /** 서버가 이 장의 내 편집을 모두 받았다고 답했다(unsent.ts): 맞춰진 연결 없이 했다고 센 것도 서버에 있다 */
  const confirmedAll = useCallback(() => {
    ledger.current.state = carryAfter(ledger.current.state, { type: 'synced' }).state
  }, [])
  /** 지금 provider를 버리고 새로 붙는다 */
  const reconnect = useCallback(() => setGeneration((g) => g + 1), [])

  return { provider, status, synced, queuePosition, reconnect, switching, abandonSwitch, confirmedAll }
}
