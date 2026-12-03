import { useEffect, useState } from 'react'
import type { ConnectionStatus } from './useRealtime'

const LABEL: Record<ConnectionStatus, string> = {
  connecting: '연결하는 중…',
  connected: '실시간 연결됨 · 자동 저장',
  reconnecting: '연결이 끊겼어요 · 다시 연결하는 중…',
  offline: '오프라인 · 탭을 닫지 마세요. 다시 연결되면 맞춰져요',
}

/** 낮은 화면에서 보이는 짧은 말(작은 화면은 점만 보이되, 끊김은 이 말을 점 옆에 보인다, #395·#414) */
const SHORT: Record<ConnectionStatus, string> = {
  connecting: '연결 중…',
  connected: '연결됨',
  reconnecting: '다시 연결 중…',
  offline: '오프라인 · 탭 닫지 마세요',
}

const SYNCING = '맞추는 중…'

/** 처음 연결이 이만큼 길어지면 점만 두지 않고 말을 점 옆에 보인다(#420-5) */
export const SLOW_CONNECT_MS = 3_000

type Props = {
  status: ConnectionStatus
  synced: boolean
  /** 서버에 새 버전이 올라왔으면 새로고침을 권한다 */
  newVersion?: boolean
  /** 점 버튼을 누르면 상태 문구를 알림으로 보인다(작은 화면은 점만 보이고 손가락에는 title이 뜨지 않는다) */
  onShow?: (text: string) => void
  /** 집중 모드: 끊긴 동안만 알약을 남긴다(상태를 읽어 주는 자리는 늘 있다, #442) */
  quiet?: boolean
  /** 서버에 닿았다고 확인되지 않은 내 변경이 있다 */
  pending?: boolean
}

/** 긴 말과 짧은 말을 함께 두고 화면에 따라 하나만 보인다(이름은 버튼의 aria-label). */
function Label({ long, short }: { long: React.ReactNode; short: React.ReactNode }) {
  return (
    <>
      <span className="pill-long" aria-hidden="true">
        {long}
      </span>
      <span className="pill-short" aria-hidden="true">
        {short}
      </span>
    </>
  )
}

export function ConnectionPill({ status, synced, newVersion = false, onShow, quiet = false, pending = false }: Props) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (status !== 'connecting') return
    const timer = window.setTimeout(() => setSlow(true), SLOW_CONNECT_MS)
    return () => {
      window.clearTimeout(timer)
      setSlow(false)
    }
  }, [status])
  const ready = status === 'connected' && synced
  const down = status === 'offline' || status === 'reconnecting' || (status === 'connecting' && slow)
  const hidden = quiet && !down
  // 쓰던 글은 이미 저장됐으니, 연결이 맞춰진 뒤에만 새로고침을 권한다.
  if (newVersion && ready && !quiet) {
    return (
      <button
        type="button"
        className="connection-pill new-version"
        aria-label="새 버전이 나왔어요 · 새로고침"
        title="새 버전이 나왔어요 · 새로고침"
        onClick={() => window.location.reload()}
      >
        <span className="status-dot new" aria-hidden="true" />
        <Label long={<>새 버전이 나왔어요 · <strong>새로고침</strong></>} short="새로고침" />
      </button>
    )
  }
  const syncing = status === 'connected' && !synced
  const tone = ready ? '' : status === 'offline' ? ' offline' : ' connecting'
  // 끊김(offline·reconnecting)은 작은 화면에서도 짧은 말을 점 옆에 보인다(#414). 연결됨·연결 중은 점만.
  const alert = status === 'offline' || status === 'reconnecting'
  // 남은 변경이 있으면 다시 붙는 중에도 오프라인과 같은 약속을 말한다(#452)
  const label = syncing ? SYNCING : status === 'reconnecting' && pending ? `${LABEL.reconnecting} · 다시 연결되면 맞춰져요` : LABEL[status]
  return (
    <span className={`connection-status${hidden ? ' is-quiet' : ''}`}>
      {!hidden && (
        <button type="button" className={`connection-pill${alert ? " pill-alert" : ""}${slow && status === "connecting" ? " pill-slow" : ""}${quiet ? " pill-quiet" : ""}`} aria-label={label} title={label} onClick={() => onShow?.(label)}>
          <span className={`status-dot${tone}`} aria-hidden="true" />
          <Label
            long={label}
            short={
              syncing ? SYNCING : status === 'offline' ? (
                // 폰의 아래 막대에는 뒤 말까지 한 줄로 안 들어가 「오프라인」만 보인다. 전체 말은 눌러서 본다(#434)
                <>
                  오프라인<span className="pill-tail">{SHORT.offline.slice('오프라인'.length)}</span>
                </>
              ) : (
                SHORT[status]
              )
            }
          />
        </button>
      )}
      {/* 바뀐 상태를 읽어 준다(점만 보이는 화면에서도) */}
      <span className="visually-hidden" role="status" aria-live="polite">
        {label}
      </span>
    </span>
  )
}
