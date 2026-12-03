import { PRIVACY_LABEL, PRIVACY_URL } from '../privacyLink'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { api, ApiError, failureKind } from '../api/client'
import { Brand } from '../components/Brand'
import { useOnline } from '../useOnline'
import './invite.css'

const COPY = {
  missing: {
    kicker: '어라?',
    title: '노트를 찾을 수 없어요',
    desc: '링크가 잘못되었거나, 만든 사람이 노트를 지웠어요. 받은 링크를 다시 확인해 주세요.',
  },
  crowded: {
    kicker: '잠시만요!',
    title: '지금 너무 많은 사람이 있어요',
    desc: '이 노트에 동시에 들어올 수 있는 인원이 꽉 찼어요. 조금 뒤에 다시 들어와 주세요.',
  },
  full: {
    kicker: '잠시만요!',
    title: '지금은 사람이 너무 많아요',
    desc: 'Daypage에 들어올 수 있는 인원도, 기다리는 줄도 가득 찼어요. 잠시 후 다시 시도해 주세요.',
    action: '다시 시도',
  },
  away: {
    kicker: '어디 가셨어요?',
    title: '자리를 비워 나갔어요',
    desc: '기다리는 사람이 있어서, 한동안 움직임이 없던 자리를 넘겨 드렸어요. 쓰던 노트는 그대로 있어요.',
    action: '다시 들어가기',
  },
  closed: {
    kicker: '안타깝지만',
    title: '닫힌 노트예요',
    desc: '운영 정책에 따라 이 노트는 닫혔어요.',
  },
  suspended: {
    kicker: '안타깝지만',
    title: '이용이 정지된 계정이에요',
    desc: '정지가 끝나면 다시 노트를 쓸 수 있어요.',
  },
  kicked: {
    kicker: '안타깝지만',
    title: '이 노트에 들어갈 수 없어요',
    desc: '노트를 만든 사람이 이 노트에서 내보냈어요.',
    next: '다시 허용되면 이 링크로 들어올 수 있어요.',
  },
  left: {
    kicker: '다녀오세요',
    title: '노트에서 나갔어요',
    desc: '같은 링크로 언제든 다시 들어올 수 있어요.',
  },
  unauthorized: {
    kicker: '잠시만요',
    title: '로그인이 풀렸어요',
    desc: '다른 곳에서 로그아웃했거나 로그인이 끝났어요. 다시 로그인하면 이 노트로 돌아와요.',
    action: '카카오 로그인',
  },
  nopage: {
    kicker: '어라?',
    title: '주소를 찾을 수 없어요',
    desc: '주소가 잘못되었어요. 받은 링크를 다시 확인하거나 첫 화면에서 시작해 주세요.',
  },
  server: {
    kicker: '앗!',
    title: '문제가 생겼어요',
    desc: '서버와 이야기하지 못했어요.',
    action: '다시 시도',
  },
  offline: {
    kicker: '앗!',
    title: '인터넷 연결이 끊겼어요',
    desc: '연결이 돌아오면 바로 다시 불러와요.',
    action: '다시 시도',
  },
} as const

type Props = {
  kind: keyof typeof COPY
  /** 있으면 '첫 화면으로' 대신 이 동작(다시 시도·다시 들어가기)을 주 버튼으로 보인다 */
  onAction?: () => void
  /** 있으면 주 버튼이 이 주소로 가는 링크가 된다(로그인 등) */
  href?: string
  /** 있으면 설명 대신 보인다(서버가 알려 준 사유 등) */
  detail?: string
  /** 「다시 시도」로 다시 불러오는 중 */
  retrying?: boolean
  /** 다시 불러왔지만 또 실패했다 */
  failed?: boolean
}

/** 운영 조치로 막힌 까닭(서버 code → 화면 종류) */
/** not_member: 참여하지 않는 조회가 받는다(장 교체 뒤 다시 읽기·기록 화면) — 그 사이 스스로 나갔다 */
export const BLOCKED_KINDS = { note_closed: 'closed', suspended: 'suspended', kicked: 'kicked', not_member: 'left' } as const
export type BlockedKind = (typeof BLOCKED_KINDS)[keyof typeof BLOCKED_KINDS]

export function blockedKind(code: string | undefined): BlockedKind | null {
  return code && code in BLOCKED_KINDS ? BLOCKED_KINDS[code as keyof typeof BLOCKED_KINDS] : null
}

export function ErrorScreen({ kind, onAction, href, detail, retrying, failed }: Props) {
  const online = useOnline()
  const copy: { kicker: string; title: string; desc: string; next?: string; action?: string } = COPY[kind]
  // 못 불러온 채 연결이 돌아오면 저절로 다시 불러온다(#420-4)
  const retry = kind === 'server' || kind === 'offline' ? onAction : undefined
  // 화면이 그려진 뒤 passive effect 가 돌기 전에 온 'online' 을 놓치지 않게 커밋 안에서 단다(#477)
  useLayoutEffect(() => {
    if (!retry) return
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [retry])
  // 내보낸 노트. 다시 허용됐는지는 노트를 새로 읽어 본다
  const kickedFrom = kind === 'kicked' ? /^\/note\/([^/]+)/.exec(window.location.pathname) : null
  const desc = (
    <>
      {detail || copy.desc}
      {copy.next && (
        <>
          <br />
          <span>{copy.next}</span>
        </>
      )}
    </>
  )
  return (
    <MessageCard kicker={copy.kicker} title={copy.title} desc={desc}>
      {kickedFrom ? (
        <>
          <EnterAgain path={kickedFrom[0]} noteId={kickedFrom[1]} />
          <Link to="/" className="btn btn-lg invite-cta invite-cta-next">
            첫 화면으로
          </Link>
        </>
      ) : href && copy.action ? (
        <a className="btn btn-kakao btn-lg invite-cta" href={href}>
          {copy.action}
        </a>
      ) : onAction && copy.action ? (
        <>
          <button type="button" className="btn btn-primary btn-lg invite-cta" aria-busy={retrying || undefined} onClick={() => retrying || onAction()}>
            {retrying ? '다시 불러오는 중…' : copy.action}
          </button>
          {/* 영역은 늘 둔다: 다시 시도가 실패로 끝날 때마다 한 번 읽힌다 */}
          {retry && (
            <p role="status" className={failed && !retrying ? 'invite-retry' : 'visually-hidden'}>
              {failed && !retrying ? '아직 연결되지 않았어요' : ''}
            </p>
          )}
          {/* 홈에서도 뜨니 문서를 새로 연다. 오프라인이면 문서를 못 받으니 이 길을 두지 않는다 */}
          {retry && online && kind !== 'offline' && (
            <Link to="/" reloadDocument className="btn btn-lg invite-cta invite-cta-next">
              첫 화면으로
            </Link>
          )}
        </>
      ) : (
        // server는 홈에서도 뜬다. 같은 주소로 가는 라우터 이동은 다시 불러오지 않으니 문서를 새로 연다
        <Link to="/" reloadDocument={kind === 'server'} className="btn btn-primary btn-lg invite-cta">
          첫 화면으로
        </Link>
      )}
    </MessageCard>
  )
}

/**
 * 내보내진 사람의 「다시 들어가 보기」(#443-15). 아직 막혀 있으면 화면을 그대로 두고 그 결과를 알린다.
 * 풀렸거나 다른 까닭이 생겼으면 노트 주소를 새로 열어 그 화면을 보인다.
 */
function EnterAgain({ path, noteId }: { path: string; noteId: string }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  async function enter() {
    setBusy(true)
    setResult('')
    try {
      await api(`/api/notes/${noteId}`)
    } catch (e) {
      const still =
        e instanceof ApiError && e.code === 'kicked' ? '아직 들어갈 수 없어요' : failureKind(e) === 'offline' ? '아직 연결되지 않았어요' : null
      if (still) {
        setBusy(false)
        return setResult(still)
      }
    }
    window.location.assign(path)
  }
  return (
    <>
      <button type="button" className="btn btn-primary btn-lg invite-cta" aria-busy={busy || undefined} onClick={() => busy || void enter()}>
        다시 들어가 보기
      </button>
      <p role="status" className={result ? 'invite-retry' : 'visually-hidden'}>
        {result}
      </p>
    </>
  )
}

/** 첫 응답을 기다리는 빈 배경. 화면 낭독기에만 알린다 */
export function LoadingScreen() {
  return (
    <div className="grid-bg">
      <p role="status" className="visually-hidden">
        불러오는 중
      </p>
    </div>
  )
}

/** 오류·대기 화면이 함께 쓰는 가운데 카드 */
export function MessageCard({
  kicker,
  title,
  desc,
  role = 'alert',
  children,
}: {
  kicker: string
  title: string
  desc: ReactNode
  role?: 'alert' | 'status'
  children?: ReactNode
}) {
  // 화면이 오류로 바뀌면 눌러 둔 단추가 사라져 초점이 body로 빠진다: 새 화면의 제목에 둬 낭독기가 이어 읽게 한다
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (role === 'alert') titleRef.current?.focus()
  }, [role])
  // 오프라인이면 손글씨·본문 웹폰트가 조각으로만 받아져 글꼴이 섞인다(#420-2). 한 시스템 글꼴로 그린다
  const online = useOnline()
  return (
    <div className={online ? 'grid-bg invite' : 'grid-bg invite font-system'}>
      <header className="invite-header">
        <Brand />
      </header>
      <main className="invite-main">
        <div className="card invite-card" role={role}>
          <p className="hand invite-kicker">{kicker}</p>
          <h1 ref={titleRef} tabIndex={-1}>
            {title}
          </h1>
          <p className="invite-desc">{desc}</p>
          {children}
          <p className="invite-foot">
            <a href={PRIVACY_URL} target="_blank" rel="noopener">
              {PRIVACY_LABEL}
            </a>
          </p>
        </div>
      </main>
    </div>
  )
}
