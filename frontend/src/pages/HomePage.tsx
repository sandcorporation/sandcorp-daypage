import { PRIVACY_LABEL, PRIVACY_URL } from '../privacyLink'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { api, ApiError, failureKind } from '../api/client'
import { logout, useMe, type MyNote, type Suspension } from '../auth/me'
import { Brand, KakaoIcon, kakaoLoginHref } from '../components/Brand'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { MemberLimitPicker } from '../components/MemberLimitPicker'
import { useToast } from '../components/Toast'
import { ARRIVE_AT_TITLE, noteDeletedNotice, useFocusOnArrival, type ArrivalState } from '../components/useFocusOnArrival'
import { ErrorScreen, LoadingScreen } from './ErrorScreen'
import './home.css'

const SEAL_HOURS = Array.from({ length: 24 }, (_, h) => h)

export function HomePage() {
  const { me, error, reload } = useMe()
  // 다시 시도하는 동안에도 못 불러온 화면을 그대로 둔다(#443-14)
  const [retried, setRetried] = useState<'running' | 'done' | null>(null)
  const retry = useCallback(() => {
    setRetried('running')
    void reload().finally(() => setRetried('done'))
  }, [reload])
  if (error instanceof ApiError && error.status === 401) return <Landing />
  if (!me) {
    if (!error) return <LoadingScreen />
    return <ErrorScreen kind={failureKind(error)} onAction={retry} retrying={retried === 'running'} failed={retried === 'done'} />
  }
  return me.authenticated ? (
    <MyNotes notes={me.notes} onChanged={reload} suspension={me.suspension ?? null} />
  ) : (
    <Landing />
  )
}

function Landing() {
  const titleRef = useRef<HTMLHeadingElement>(null)
  useFocusOnArrival(titleRef)
  // 방금 로그아웃했으면 결과를 알린다(#443-30). 방문 기록에서는 지워 새로고침에 되풀이하지 않는다.
  const arrival = useLocation().state as ArrivalState
  const navigate = useNavigate()
  // 로그아웃 뒤의 이동 상태는 이 화면이 처음 그려진 뒤에 올 수도 있다
  const [loggedOut, setLoggedOut] = useState(false)
  if (arrival?.loggedOut && !loggedOut) setLoggedOut(true)
  useEffect(() => {
    if (arrival?.loggedOut) navigate('.', { ...ARRIVE_AT_TITLE, replace: true })
  }, [arrival?.loggedOut, navigate])
  return (
    <div className="grid-bg">
      <header className="home-header">
        <Brand />
        <nav className="home-nav">
          <a href="#how" className="home-nav-link">
            이용 방법
          </a>
          <a className="btn btn-kakao" href={kakaoLoginHref('/')}>
            <KakaoIcon size={18} />
            카카오 로그인
          </a>
        </nav>
      </header>

      <main className="landing">
        <section className="landing-copy">
          {/* 글과 함께 새로 생긴 live 영역은 놓치는 낭독기가 있어 영역은 늘 둔다(#452-14) */}
          <p className={loggedOut ? 'landing-bye' : 'visually-hidden'} role="status">
            {loggedOut && (
              <>
                로그아웃했어요 · <a href={kakaoLoginHref('/')}>다시 로그인</a>
              </>
            )}
          </p>
          <p className="hand landing-kicker">오늘도 한 페이지, 같이 채워요</p>
          <h1 ref={titleRef} tabIndex={-1}>
            링크 하나로 열리는
            <br />
            함께 쓰는 하루 노트
          </h1>
          <p className="landing-desc">
            그리기·쓰기·지우기, 사진 붙이기. 링크를 받은 사람은 누구나 같은 페이지에 실시간으로 그릴 수 있어요. 밤 12시(노트마다 정할 수 있어요)가 되면
            새 페이지가 펼쳐지고, 지난 페이지는 기록에 고이 남습니다.
          </p>
          <div className="landing-cta">
            <a className="btn btn-kakao btn-lg" href={kakaoLoginHref('/')}>
              <KakaoIcon size={22} />
              카카오로 시작하기
            </a>
          </div>
          <p className="landing-note">
            로그인하면 ‘졸린 수달’ 같은 랜덤 닉네임이 붙어요. 카카오 프로필 이름은 다른 사람에게 보이지 않아요.
          </p>
        </section>

        <section className="landing-art" aria-hidden="true">
          <div className="landing-sheet">
            <div className="landing-sheet-top">
              <span>오늘의 페이지</span>
              <span className="landing-live">
                <span className="dot" />
                3명 함께 쓰는 중
              </span>
            </div>
            <LandingSheetArt />
          </div>
          <div className="hand landing-sticker">자정에 새 페이지!</div>
        </section>
      </main>

      <section id="how" className="how">
        {[
          ['노트를 만들고', '카카오로 로그인하고 버튼 한 번이면 나만의 긴 링크가 생겨요.'],
          ['링크를 건네면', '받은 사람도 로그인만 하면 같은 페이지에서 동시에 그리고 쓸 수 있어요.'],
          ['매일 정한 시각에 새 페이지로', '기본은 자정. 밤샘 모임은 새벽 4시처럼 노트마다 정해요. 지난 페이지는 기록에서 언제든 볼 수 있지만, 고칠 수는 없어요.'],
        ].map(([title, desc], i) => (
          <div key={title} className="how-card">
            <p className="hand how-num">{i + 1}</p>
            <h2>{title}</h2>
            <p>{desc}</p>
          </div>
        ))}
      </section>

      <footer className="home-footer">
        <a href="https://sandcorp.co.kr/?utm_source=daypage&utm_medium=footer">Made by Sandcorp</a>
        {' · '}
        <a href={PRIVACY_URL} target="_blank" rel="noopener">
          {PRIVACY_LABEL}
        </a>
      </footer>
    </div>
  )
}

/**
 * #423 랜딩 견본 종이: 줄·제목·목록·형광펜·동그라미·이름표를 모두 440×340 한 좌표계에 그린다. 폭이 바뀌어도 통째로 늘고 준다.
 * 글 폭은 textLength 로 못 박아 어느 글꼴이 잡혀도 형광펜이 「(우유, 계란)」 위에 놓인다.
 */
function LandingSheetArt() {
  return (
    <svg className="landing-sheet-body" viewBox="0 0 440 340" fill="none">
      {Array.from({ length: 11 }, (_, i) => (
        <line key={i} className="landing-rule" x1="0" x2="440" y1={(i + 1) * 30} y2={(i + 1) * 30} />
      ))}
      <g className="hand landing-ink">
        <text className="landing-sheet-title" x="14" y="42" textLength="90">
          오늘 할 일
        </text>
        <g className="landing-sheet-list">
          <text x="22" y="91" textLength="93">
            - 회의록 정리
          </text>
          <text x="22" y="121" textLength="66">
            - 장 보기
          </text>
          <text className="landing-marked" x="95" y="121" textLength="94">
            (우유, 계란)
          </text>
          <text x="22" y="151" textLength="82">
            - 6시 운동!!
          </text>
        </g>
      </g>
      <path className="landing-highlight" d="M98 130c30 -6 62 -4 94 2" stroke="var(--yellow)" strokeWidth="16" strokeLinecap="round" opacity="0.55" />
      <path className="landing-circle" d="M260 60c40-30 110-20 120 30s-50 80-90 60-60-60-30-90z" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
      <path className="landing-check" d="M300 95l14 14 26-30" stroke="var(--accent)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M60 250c20-30 40 20 60-5s40-25 60 5 40 15 60-10" stroke="var(--orange)" strokeWidth="3" strokeLinecap="round" />
      <LandingCursor x={330} y={196} width={75} color="var(--orange)" name="용감한 고구마" />
      <LandingCursor x={150} y={280} width={51} color="var(--accent)" name="졸린 수달" />
    </svg>
  )
}

/** 이름표: `width` 는 글 폭이고 좌우로 8씩 여백을 둔다 */
function LandingCursor({ x, y, width, color, name }: { x: number; y: number; width: number; color: string; name: string }) {
  return (
    <g className="landing-cursor">
      <rect x={x} y={y} width={width + 16} height="23" rx="6" fill={color} />
      <text x={x + 8} y={y + 12} textLength={width}>
        {name}
      </text>
    </g>
  )
}

function MyNotes({ notes, onChanged, suspension }: { notes: MyNote[]; onChanged: () => void; suspension: Suspension | null }) {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [memberLimit, setMemberLimit] = useState<number | null>(null)
  const [sealHour, setSealHour] = useState(0)
  const sealHourId = useId()
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<MyNote | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const titleRef = useRef<HTMLHeadingElement>(null)
  useFocusOnArrival(titleRef)
  const { toast, show } = useToast()
  // 노트 화면에서 지우고 온 알림. 한 번 읽으면 방문 기록에서 지워 새로고침에 되풀이하지 않는다.
  const arrival = useLocation().state as ArrivalState
  const notice = arrival?.notice
  useEffect(() => {
    if (!notice) return
    show(notice)
    navigate('.', { ...ARRIVE_AT_TITLE, replace: true })
  }, [notice, show, navigate])

  function closeDelete() {
    // 응답을 기다리는 동안 Escape·바깥 누르기로 닫으면 실패 글이 보일 곳이 없다.
    if (busy) return
    setDeleting(null)
    setDeleteError(null)
  }

  async function confirmDelete() {
    if (!deleting) return
    setBusy(true)
    setDeleteError(null)
    try {
      await api<void>(`/api/notes/${deleting.id}`, { method: 'DELETE' })
      // 지운 노트의 단추는 곧 사라지므로 제목으로 옮긴다
      titleRef.current?.focus()
      setDeleting(null)
      show(noteDeletedNotice(deleting.name))
      onChanged()
    } catch (err) {
      setDeleteError(
        err instanceof ApiError && err.status === 403 ? err.message : '노트를 지우지 못했어요. 잠시 후 다시 시도해 주세요.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault()
    if (creating) return
    setCreating(true)
    setError(null)
    try {
      const note = await api<{ id: string }>('/api/notes', {
        method: 'POST',
        body: JSON.stringify({ name, memberLimit, sealHour }),
      })
      navigate(`/note/${note.id}`, ARRIVE_AT_TITLE)
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'suspended' ? err.message : '노트를 만들지 못했어요. 잠시 후 다시 시도해 주세요.',
      )
      setCreating(false)
    }
  }

  async function doLogout() {
    await logout()
    // 로그아웃 단추는 화면과 함께 사라진다
    navigate('/', { state: { ...ARRIVE_AT_TITLE.state, loggedOut: true }, replace: true })
    onChanged()
  }

  return (
    <div className="grid-bg">
      <header className="home-header">
        <Brand />
        <button type="button" className="btn" onClick={doLogout}>
          로그아웃
        </button>
      </header>
      <main className="mynotes">
        {suspension && (
          <section className="card suspended-card" role="alert">
            <h2>이용이 정지된 계정이에요</h2>
            <p>
              {suspension.until
                ? `${new Date(suspension.until).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}까지 노트에 들어가거나 새 노트를 만들 수 없어요.`
                : '노트에 들어가거나 새 노트를 만들 수 없어요.'}
            </p>
            <p className="suspended-reason">사유: {suspension.reason}</p>
          </section>
        )}
        <form className="card new-note" onSubmit={create}>
          <p className="hand new-note-kicker">새 페이지를 펼쳐요</p>
          <h1 ref={titleRef} tabIndex={-1}>
            새 노트 만들기
          </h1>
          <label className="field">
            <span>노트 이름</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="이름 없는 노트"
              maxLength={60}
            />
          </label>
          <MemberLimitPicker value={memberLimit} onChange={setMemberLimit} />
          <div className="field">
            <label htmlFor={sealHourId}>새 페이지 시각(정각)</label>
            <select id={sealHourId} value={sealHour} onChange={(e) => setSealHour(Number(e.target.value))}>
              {SEAL_HOURS.map((h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, '0')}:00
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn btn-primary btn-lg" aria-disabled={creating || undefined}>
            {creating ? '만드는 중…' : '노트 만들기'}
          </button>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </form>

        <section className="note-list" aria-labelledby="my-notes-title">
          <h2 id="my-notes-title">내 노트</h2>
          {notes.length === 0 ? (
            <p className="empty">아직 노트가 없어요. 새 노트를 만들거나 받은 링크로 들어가 보세요.</p>
          ) : (
            <ul>
              {notes.map((n) => (
                <li key={n.id} className="note-item">
                  <Link to={`/note/${n.id}`} className="note-card">
                    <span className="note-card-thumb" aria-hidden="true" />
                    <span className="note-card-body">
                      {/* 좁은 카드에서 줄인 이름은 툴팁으로 끝까지 본다(#439) */}
                      <span className="note-card-name" title={n.name}>{n.name}</span>
                      <span className="note-card-meta">
                        참여 {n.memberCount}
                        {n.memberLimit ? ` / ${n.memberLimit}` : ''}명{n.isOwner ? ' · 내가 만듦' : ''}
                        {n.closed ? ' · 닫힌 노트' : ''}
                      </span>
                    </span>
                  </Link>
                  {n.isOwner && (
                    <button
                      type="button"
                      className="note-delete"
                      aria-label={`노트 삭제: ${n.name}`}
                      title="노트 삭제"
                      onClick={() => setDeleting(n)}
                    >
                      <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                        <path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      {/* 보이는 낱말은 단추 이름(「노트 삭제: …」)에 든 「삭제」다(#439). 좁은 카드는 아이콘만 */}
                      <span className="note-delete-label" aria-hidden="true">삭제</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
      {deleting && (
        <ConfirmDialog
          title={`노트 지우기 — ‘${deleting.name}’`}
          confirmLabel="삭제"
          busy={busy}
          onConfirm={confirmDelete}
          onCancel={closeDelete}
        >
          <p>오늘 페이지와 지난 기록까지 모두 바로 사라지고, 되돌릴 수 없어요.</p>
          {deleting.memberCount > 1 && <p>함께 쓰던 참여자 {deleting.memberCount - 1}명도 더는 볼 수 없어요.</p>}
          {deleteError && (
            <p className="form-error" role="alert">
              {deleteError}
            </p>
          )}
        </ConfirmDialog>
      )}
      {toast}
    </div>
  )
}
