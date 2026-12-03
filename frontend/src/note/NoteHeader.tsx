import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { Link } from 'react-router'
import { Logo } from '../components/Brand'
import { useIsPhone, useMediaQuery } from '../components/useIsPhone'
import { Countdown } from './Countdown'
import { NoteName } from './NoteName'
import { PeopleButton } from './PeopleButton'
import { formatShortDate, formatSince, seqName, seqTail } from './time'
import type { NoteDetail, OpenPage, Peer } from './types'

type Props = {
  note: NoteDetail
  page: OpenPage
  clockOffset: number
  peers: Peer[]
  onRename: (name: string) => Promise<void>
  onShare: () => void
  settings?: ReactNode
  titleRef?: Ref<HTMLHeadingElement>
}

export function NoteHeader({ note, page, clockOffset, peers, onRename, onShare, settings, titleRef }: Props) {
  const shown = [{ nickname: note.me.nickname, color: note.me.color, isMe: true }, ...peers]
  const isPhone = useIsPhone()
  // 1280~1439에서 얼굴 여섯이 자리를 넓게 잡으면 닉네임·노트 이름 길이에 따라 머리말이 두 줄로 불어난다(#192): 얼굴은 셋까지
  const isMedium = useMediaQuery('(max-width: 1439px)')
  // 360 폭에서는 얼굴 하나와 「+n」(#420-7): 둘이면 단추 줄이 한 줄에 들지 않는다. 390 은 앞의 둘(spec S38a)
  const isTiny = useMediaQuery('(max-width: 380px)')
  // 1279 아래는 닉네임까지 놓으면 머리말이 두 줄이 된다(#430-4, #434): 얼굴 둘과 짧은 접속 수만 남긴다. 폰은 내 닉네임을
  // 남은 시간 옆에 두고, 태블릿은 접속 목록에 두며 접속 단추 이름으로 읽힌다
  const isCompact = useMediaQuery('(max-width: 1279px)') || isPhone
  const isTablet = isCompact && !isPhone
  // 721~1023 은 부제가 한 줄에 들게 순번을 「N장」으로 줄인다(#452)
  const isNarrowTablet = useMediaQuery('(min-width: 721px) and (max-width: 1023px)')
  const faces = isTiny ? 1 : isCompact ? 2 : isMedium ? 3 : 6
  const me = (
    <span className="me-label">
      나: <b>{note.me.nickname}</b>
    </span>
  )
  // 자정을 넘겼는지는 서버 시각으로 본다. 켜 둔 화면에서도 자정이 지나면 바뀐다. 상태는 보일 글이라, 글이 같으면
  // 다시 그리지 않는다(#452-13)
  const started = page.startedAt ?? page.openedAt
  const sinceNow = () => formatSince(started, Date.now() + clockOffset)
  const [since, setSince] = useState(sinceNow)
  useEffect(() => {
    const tick = () => setSince(formatSince(started, Date.now() + clockOffset))
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [started, clockOffset])
  const ref = useRef<HTMLElement>(null)
  // 머리글 높이를 --note-header-h로 알린다. 툴바가 이 아래에 붙는다(휴대폰에서는 머리글이 두 줄로 높아진다).
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const root = document.documentElement
    const update = () => root.style.setProperty('--note-header-h', `${el.offsetHeight}px`)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--note-header-h')
    }
  }, [])
  return (
    <header ref={ref} className="note-header">
      <div className="note-header-left">
        <Link to="/" aria-label="Daypage 홈" className="icon-link note-home">
          <Logo size={28} />
        </Link>
        <div className="note-title">
          <h1 ref={titleRef} className="note-heading" tabIndex={-1} aria-label={note.name}>
            <NoteName name={note.name} editable={note.isOwner} onRename={onRename} />
          </h1>
          <p className="note-sub">
            {page.seq > 1 && <span className="note-sub-seq">{page.seq}번째 페이지 · </span>}
            <span className="note-sub-date" title={page.seq > 1 ? seqName(page.seq) : undefined}>
              {since ?? formatShortDate(page.date)}
              {isNarrowTablet && page.seq > 1 ? ` ${page.seq}장` : seqTail(page.seq)} ·{!isNarrowTablet && ' '}
            </span>
            {/* 768~820 은 「…부터」처럼 길면 단추 줄이 내려가는 대신 남은 시간이 둘째 줄로 간다 */}
            {isNarrowTablet && ' '}
            <Countdown until={page.dueAt} clockOffset={clockOffset} />
            {isPhone && me}
          </p>
        </div>
      </div>

      <div className="note-header-right">
        {/* 아바타 자리는 가장 많이 보일 때(얼굴 + 「+n」)만큼 늘 잡아 둔다. 접속자 수로 머리글 줄이 바뀌면 그 아래 지면이 긋는 중에 밀린다 */}
        <div
          className="avatars"
          role="group"
          aria-label={`지금 접속 ${shown.length}명`}
          style={{ '--avatar-slots': faces + 1 } as CSSProperties}
          // 짧은 접속 수 글의 자리도 같이 잡아 둔다
          data-count={isTablet ? 'short' : undefined}
        >
          {/* 태블릿도 접속 수를 글로 보여야 정원(「참여 n / m명」)과 갈린다(#430-8). 폰은 자리가 없다 */}
          <PeopleButton
            people={shown}
            faces={faces}
            countLabel={isPhone ? undefined : isCompact ? '접속' : '지금 접속'}
            mine={isTablet ? note.me.nickname : undefined}
          />
        </div>
        {!isCompact && me}
        {settings}
        <Link to={`/note/${note.id}/history`} className="btn" aria-label="기록" title="기록">
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.8" />
            <path d="M10 6v4l3 2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <span className="btn-label">기록</span>
          <span className="btn-caption" aria-hidden="true">
            기록
          </span>
        </Link>
        <button type="button" className="btn btn-primary" onClick={onShare} aria-label="링크 공유" title="링크 공유">
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M8 12l4-4M7 9l-2 2a3 3 0 004 4l2-2M13 11l2-2a3 3 0 00-4-4l-2 2"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
          <span className="btn-label">링크 공유</span>
          <span className="btn-caption" aria-hidden="true">
            공유
          </span>
        </button>
      </div>
    </header>
  )
}
