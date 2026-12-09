import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import * as Y from 'yjs'
import { api, ApiError, failureKind } from '../api/client'
import { useToast } from '../components/Toast'
import { formatHourRange, formatPageKey, formatPagePeriod, formatShortDate, seqSuffix } from '../note/time'
import { pageCounts } from './pageCounts'
import { ZoomControl, type Zoom } from '../note/ZoomControl'
import type { NoteDetail } from '../note/types'
import { isPageEmpty } from '../page/doc'
import { bookFileName, bookOrder, comparePages, isBookCancelled, renderNoteBook, type BookSource } from '../page/exportPdf'
import { downloadBlob, exportFileName, pageFileTail, pngCaption, renderPagePng } from '../page/exportPng'
import { normalizePaper, paperImageBase, type Paper } from '../page/paper'
import { PaperImageLoadError } from '../page/paperImage'
import { PageView } from '../page/PageView'
import { TextLayer } from '../page/TextLayer'
import { PhotoImages } from '../page/PhotoLayer'
import { photoBase } from '../page/photos'
import { blockedKind, ErrorScreen, type BlockedKind } from '../pages/ErrorScreen'
import { InvitePage } from '../pages/InvitePage'
import { loadFullInvite, type Preview } from '../pages/preview'
import '../note/note.css'
import './history.css'

type SealedPage = {
  key: string
  date: string
  seq: number
  openedAt: string
  closedAt: string
  participantCount: number
  strokeCount: number
  textBoxCount?: number | null
  photoCount?: number
  paper?: unknown
}

const noop = () => {}
const NO_EDITORS = new Map()

/** 내지 이미지를 못 받아 내보내기를 멈췄을 때의 알림(이미지 없이 만들지 않는다) */
const IMAGE_RETRY = '내지 이미지를 불러오지 못했어요. 다시 해 보세요'

export function HistoryPage() {
  const { noteId = '', pageKey } = useParams()
  const navigate = useNavigate()
  const [note, setNote] = useState<NoteDetail | null>(null)
  const [pages, setPages] = useState<SealedPage[] | null>(null)
  const [error, setError] = useState<'missing' | 'server' | 'offline' | null>(null)
  // 다시 시도하는 동안에도 못 불러온 화면을 그대로 둔다(#443-14)
  const [retried, setRetried] = useState<'running' | 'done' | null>(null)
  const [blocked, setBlocked] = useState<{ kind: BlockedKind; detail: string } | null>(null)
  const [full, setFull] = useState<Preview | null>(null)
  const [binding, setBinding] = useState<{ done: number; total: number } | null>(null)
  const [bindingNotice, setBindingNotice] = useState('')
  const bindingAbort = useRef<AbortController | null>(null)
  const bookRef = useRef<HTMLButtonElement>(null)
  const cancelBookRef = useRef<HTMLButtonElement>(null)
  const { toast, show } = useToast()

  // 들어와 다 불러오면 제목에 초점을 둔다(낭독기가 「지난 페이지」로 간다, #443-34). 장을 고를 때는 옮기지 않는다
  const titleRef = useRef<HTMLHeadingElement>(null)
  const loaded = note !== null && pages !== null
  useEffect(() => {
    if (loaded) titleRef.current?.focus()
  }, [loaded])

  // 화면을 떠나면 엮던 책을 멈춘다
  useEffect(() => () => bindingAbort.current?.abort(), [])

  // 커지면 기록을 다시 읽는다
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => {
    setRetried('running')
    setAttempt((n) => n + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    // 「아직 연결되지 않았어요」는 다시 시도가 실패로 끝났을 때만 말한다. 첫 불러오기 실패는 제목만(#449)
    const settleRetry = () => setRetried((r) => (r === 'running' ? 'done' : r))
    // 노트를 먼저 부른다. 여기서 참여하게 되고, 같이 부르면 기록 목록의 not_member가 먼저 와서 까닭을 가린다.
    api<NoteDetail>(`/api/notes/${noteId}`)
      .then(async (n) => {
        const p = await api<SealedPage[]>(`/api/notes/${noteId}/pages`)
        if (cancelled) return
        setError(null)
        setNote(n)
        setPages(p)
      })
      .catch(async (e) => {
        if (cancelled) return
        if (e instanceof ApiError && e.status === 401) {
          window.location.href = `/note/${noteId}`
          return
        }
        if (e instanceof ApiError && e.code === 'note_full') {
          // 두 요청 사이에 노트가 닫혔으면 정원이 아니라 닫힘을 알린다
          const invite = await loadFullInvite(noteId)
          if (cancelled) return
          settleRetry()
          if (invite.kind === 'invite') return (setError(null), setFull(invite.preview))
          if (invite.kind === 'blocked') return setBlocked({ kind: invite.reason, detail: invite.detail })
          return setError('server')
        }
        const kind = e instanceof ApiError ? blockedKind(e.code) : null
        if (kind) return setBlocked({ kind, detail: (e as ApiError).message })
        settleRetry()
        setError(e instanceof ApiError && (e.status === 404 || e.status === 403) ? 'missing' : failureKind(e))
      })
    return () => {
      cancelled = true
    }
  }, [noteId, attempt])

  const selected = pageKey ?? pages?.[0]?.key ?? null

  /** 지난 페이지와 오늘 페이지(비어 있지 않으면)를 날짜순으로 엮은 PDF 책을 내려받는다. 장은 하나씩 받아 그린다. */
  async function saveBook() {
    if (!note || !pages || pages.length === 0 || binding) return
    const abort = new AbortController()
    bindingAbort.current = abort
    setBinding({ done: 0, total: pages.length })
    setBindingNotice('책을 엮기 시작했어요')
    try {
      const sources: BookSource[] = pages
        .filter((p) => p.key !== note.page.key)
        .map((p) => ({
          page: { ...p, paper: normalizePaper(p.paper) },
          load: async () => {
            const doc = new Y.Doc()
            const buf = await api<ArrayBuffer>(`/api/notes/${noteId}/pages/${p.key}`, { signal: abort.signal })
            Y.applyUpdate(doc, new Uint8Array(buf))
            return doc
          },
        }))
      // 오늘 장은 아직 봉인되지 않았다. 지금 종이로 그리고, 비었으면 빈 날처럼 건너뛴다.
      const today = new Y.Doc()
      Y.applyUpdate(today, new Uint8Array(await api<ArrayBuffer>(`/api/notes/${noteId}/today`, { signal: abort.signal })))
      if (!isPageEmpty(today)) {
        // 앞 장을 바로 보관했으면 오늘 장의 openedAt은 지난 경계다. 실제 시작은 앞 장이 닫힌 때다.
        const lastClosed = pages.find((p) => p.key !== note.page.key)?.closedAt
        const startedLate = lastClosed !== undefined && new Date(lastClosed) > new Date(note.page.openedAt)
        sources.push({
          page: {
            key: note.page.key,
            date: note.page.date,
            seq: note.page.seq,
            openedAt: startedLate ? lastClosed : note.page.openedAt,
            closedAt: note.page.dueAt,
            paper: normalizePaper(note.paper),
          },
          load: async () => today,
        })
      } else {
        today.destroy()
      }
      if (sources.length === 0) throw new Error('엮을 장이 없어요')
      sources.sort((a, b) => comparePages(a.page, b.page))
      const ordered = bookOrder(sources.map((s) => s.page))
      setBinding({ done: 0, total: sources.length })
      const blob = await renderNoteBook({
        noteName: note.name,
        memberCount: note.memberCount,
        pages: sources,
        photos: photoBase(noteId),
        paperImages: paperImageBase(noteId),
        signal: abort.signal,
        onProgress: (done, total) => setBinding({ done, total }),
      })
      downloadBlob(blob, bookFileName(note.name, ordered[0].date, ordered[ordered.length - 1].date))
      setBindingNotice('책을 내려받았어요')
    } catch (e) {
      // 실패는 토스트가 알린다
      const cancelled = abort.signal.aborted || isBookCancelled(e)
      setBindingNotice(cancelled ? '책 엮기를 취소했어요' : '')
      if (!cancelled) show(e instanceof PaperImageLoadError ? IMAGE_RETRY : '책을 만들지 못했어요')
    } finally {
      // ‘취소’는 곧 사라진다. 그 사이 다른 자리로 옮겨 간 초점은 빼앗지 않는다.
      const at = document.activeElement
      if (at === document.body || at === cancelBookRef.current) bookRef.current?.focus()
      bindingAbort.current = null
      setBinding(null)
    }
  }

  if (blocked) return <ErrorScreen kind={blocked.kind} detail={blocked.detail} />
  if (error)
    return <ErrorScreen kind={error} onAction={error === 'missing' ? undefined : retry} retrying={retried === 'running'} failed={retried === 'done'} />
  if (full)
    return <InvitePage noteId={noteId} noteName={full.name} online={full.online} isFull={full.isFull} loggedIn />
  if (!note || !pages) return <div className="grid-bg" />

  return (
    <div className="history-screen">
      <header className="note-header">
        <div className="note-header-left">
          <Link to={`/note/${noteId}`} aria-label="오늘 페이지로 돌아가기" className="icon-link">
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
              <path d="M13 5l-6 6 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
          <div className="note-title">
            <p className="note-name">{note.name} · 기록</p>
            <p className="note-sub">읽기 전용</p>
          </div>
        </div>
        <Link to={`/note/${noteId}`} className="btn btn-primary">
          오늘 페이지 열기
        </Link>
      </header>

      {pages.length === 0 ? (
        <main className="history-empty">
          <h1 ref={titleRef} className="hand" tabIndex={-1}>
            아직 지난 페이지가 없어요
          </h1>
          {/* 노트의 실제 시각을 말한다. 기본(0시)은 「기본 밤 12시」 그대로다(#452-18) */}
          <p>새 페이지가 열리는 시각({note.sealHour ? `${String(note.sealHour).padStart(2, '0')}:00` : '기본 밤 12시'})이 지나면 쓰던 페이지가 이곳에 보관돼요.</p>
        </main>
      ) : (
        <main className="history-main">
          <section className="history-list" aria-labelledby="history-title">
            <div className="history-list-head">
              <h1 ref={titleRef} id="history-title" tabIndex={-1}>
                지난 페이지
              </h1>
              <button
                ref={bookRef}
                type="button"
                className="btn"
                onClick={saveBook}
                aria-disabled={binding !== null || undefined}
                title="지난 페이지와 오늘 페이지를 날짜순으로 엮은 PDF를 내려받아요"
              >
                {binding ? `엮는 중… ${binding.done}/${binding.total}` : '책으로 저장 (PDF)'}
              </button>
              {binding && (
                <button ref={cancelBookRef} type="button" className="btn" onClick={() => bindingAbort.current?.abort()}>
                  취소
                </button>
              )}
            </div>
            <p className="visually-hidden" role="status">
              {bindingNotice}
            </p>
            <ol>
              {pages.map((p) => (
                <li key={p.key}>
                  <button
                    type="button"
                    className="history-item"
                    aria-current={p.key === selected ? 'true' : undefined}
                    onClick={() => navigate(`/note/${noteId}/history/${p.key}`)}
                  >
                    {/* 그림 미리보기가 없는데 그림 자리 상자만 있으면 그림이 빠진 것처럼 보인다: 날짜·쓴 사람·획·글 상자 수만 보인다 */}
                    <span>
                      <span className="history-date">
                        {formatShortDate(p.date)}
                        {seqSuffix(p.seq)}
                      </span>
                      <span className="history-meta">
                        {formatHourRange(p.openedAt, p.closedAt) && `${formatHourRange(p.openedAt, p.closedAt)} · `}
                        {pageCounts(p.participantCount, p.strokeCount, p.textBoxCount, p.photoCount)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
          {selected && (
            <SealedPageView
              key={selected}
              noteId={noteId}
              noteName={note.name}
              pageKey={selected}
              paper={normalizePaper(pages?.find((p) => p.key === selected)?.paper)}
              span={pages?.find((p) => p.key === selected)}
            />
          )}
        </main>
      )}
      {toast}
    </div>
  )
}

/** 장 하나를 읽기 전용으로 보인다. src를 주면 그 주소에서 문서를 받는다(운영자 보기). */
export function SealedPageView({
  noteId,
  noteName,
  pageKey,
  paper,
  src,
  photos,
  staff = false,
  label,
  span,
}: {
  noteId: string
  noteName: string
  /** 장의 키(`2026-10-21`, `2026-10-21-2`) */
  pageKey: string
  paper: Paper
  src?: string
  /** 사진 주소 앞부분(없으면 참여자용 photoBase(noteId)) */
  photos?: string
  /** 운영자 화면: 내지 이미지도 /api/admin 쪽 주소로 받는다 */
  staff?: boolean
  /** 제목(없으면 날짜) */
  label?: string
  /** 열려 있던 때(closedAt이 없으면 아직 열린 장). 하루를 다 채우지 않았으면 제목 밑(닫힌 장)과 저장 파일 이름에 기간을 보인다. */
  span?: { openedAt: string; closedAt?: string }
}) {
  const doc = useMemo(() => new Y.Doc(), [])
  const [loaded, setLoaded] = useState<'loading' | 'ok' | 'missing'>('loading')
  const [scale, setScale] = useState(0.5)
  const [zoom, setZoom] = useState<Zoom>('fit')
  const onZoom = useCallback((z: number) => setZoom(z), [])
  const [home, setHome] = useState(0)
  const chooseZoom = (z: Zoom) => {
    setZoom(z)
    if (z === 'fit') setHome((n) => n + 1)
  }
  const [saving, setSaving] = useState(false)
  const { toast, show } = useToast()
  const photoSrc = photos ?? photoBase(noteId)
  const paperImages = paperImageBase(noteId, staff)
  const period = span?.closedAt ? formatPagePeriod(span.openedAt, span.closedAt) : null

  useEffect(() => {
    api<ArrayBuffer>(src ?? `/api/notes/${noteId}/pages/${pageKey}`)
      .then((buf) => {
        Y.applyUpdate(doc, new Uint8Array(buf))
        setLoaded('ok')
      })
      .catch(() => setLoaded('missing'))
  }, [doc, noteId, pageKey, src])

  async function save() {
    if (saving) return
    setSaving(true)
    try {
      const saved = span && { openedAt: span.openedAt, closedAt: span.closedAt ?? new Date().toISOString() }
      const png = await renderPagePng(doc, 1, paper, photoSrc, pngCaption(noteName, pageKey, saved), paperImages)
      downloadBlob(png, exportFileName(noteName, pageFileTail(pageKey, saved)))
      show('이미지를 내려받았어요')
    } catch (e) {
      show(e instanceof PaperImageLoadError ? IMAGE_RETRY : '이미지를 만들지 못했어요')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="history-view" aria-label={`${formatPageKey(pageKey)} 페이지`}>
      <div className="history-view-head">
        <div className="history-view-title">
          <h2>{label ?? formatPageKey(pageKey)}</h2>
          {period && (
            <p className="history-period">
              {period.range}
              {period.reason && <span> · {period.reason}</span>}
            </p>
          )}
        </div>
        <div className="history-view-actions">
          <span className="readonly-badge">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
              <path d="M5.5 7V5a2.5 2.5 0 015 0v2" stroke="currentColor" strokeWidth="1.6" />
            </svg>
            읽기 전용
          </span>
          {/* 저장하는 동안 disabled를 쓰면 초점이 body로 빠진다 */}
          <button type="button" className="btn" onClick={save} disabled={loaded !== 'ok'} aria-disabled={saving || undefined}>
            {saving ? '저장하는 중…' : '이미지로 저장'}
          </button>
        </div>
      </div>
      {loaded === 'missing' ? (
        <p className="empty">이 페이지를 불러오지 못했어요.</p>
      ) : (
        <PageView
          doc={doc}
          paper={paper}
          paperImages={paperImages}
          tool="select"
          ink="#000"
          widthLevel={1}
          author=""
          readOnly
          onScale={setScale}
          zoom={zoom}
          home={home}
          onZoom={onZoom}
          underlay={<PhotoImages doc={doc} base={photoSrc} scale={scale} />}
        >
          <TextLayer
            doc={doc}
            tool="select"
            scale={scale}
            readOnly
            origin={null}
            focusId={null}
            onFocusHandled={noop}
            onEditing={noop}
            editors={NO_EDITORS}
            me=""
          />
        </PageView>
      )}
      <ZoomControl scale={scale} zoom={zoom} onZoom={chooseZoom} />
      {toast}
    </section>
  )
}
