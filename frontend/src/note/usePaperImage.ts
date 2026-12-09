import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { deletePaperImage, PaperImageUnreadable, shrinkPaperImage, uploadPaperImage } from '../page/paperImage'

type Options = {
  noteId: string
  /** 서버가 돌려준 갱신된 종이를 확인 종이 규칙(paperSync)으로 받는다 */
  accept: (raw: unknown) => void
  /** 실시간 연결이 연결 상태인가 */
  connected: boolean
  show: (message: string) => void
}

export type PaperImageControl = {
  busy: 'upload' | 'remove' | null
  /** 쓸 수 없는 까닭(툴팁). 쓸 수 있으면 null */
  blocked: string | null
  upload: (file: File) => void
  remove: () => void
}

/** 고른 파일을 그림으로 읽지 못함 */
class NotAnImage extends Error {}

/** 요청을 낸 뒤 연결이 끊긴 것(응답을 기다리지 않고 실패로 본다) */
class ConnectionLost extends Error {}

export const OFFLINE_REASON = '연결이 끊겨 있어요. 다시 연결되면 쓸 수 있어요'

/**
 * 내지 이미지 올리기·바꾸기·지우기. 화면은 낙관적으로 바꾸지 않는다: 요청이 끝나 응답을 받은 뒤에만 배경이 바뀌고,
 * 실패하면 기존 배경 그대로 이유를 알린다. 연결이 끊긴 사이에는 쓸 수 없고, 요청을 낸 뒤 끊기면 실패로 본다
 * (재시도 큐 없음 — 서버에서 이미 커밋됐더라도 재연결 때 받는 snapshot이 최종 상태로 맞춘다).
 */
export function usePaperImage({ noteId, accept, connected, show }: Options): PaperImageControl {
  const [busy, setBusy] = useState<PaperImageControl['busy']>(null)
  const loseConnection = useRef<(() => void) | null>(null)
  const busyRef = useRef(false)

  useEffect(() => {
    if (!connected) loseConnection.current?.()
  }, [connected])

  const run = useCallback(
    async (kind: 'upload' | 'remove', request: () => Promise<unknown>, done: string, failed: string) => {
      if (busyRef.current) return
      busyRef.current = true
      setBusy(kind)
      try {
        const lost = new Promise<never>((_, reject) => {
          loseConnection.current = () => reject(new ConnectionLost())
        })
        const raw = await Promise.race([request(), lost])
        accept(raw)
        show(done)
      } catch (e) {
        show(reason(e, failed))
      } finally {
        loseConnection.current = null
        busyRef.current = false
        setBusy(null)
      }
    },
    [accept, show],
  )

  const upload = useCallback(
    (file: File) =>
      void run(
        'upload',
        async () => {
          let shrunk: Awaited<ReturnType<typeof shrinkPaperImage>>
          try {
            shrunk = await shrinkPaperImage(file)
          } catch (e) {
            throw e instanceof PaperImageUnreadable ? e : new NotAnImage()
          }
          return uploadPaperImage(noteId, shrunk.data, shrunk.mime)
        },
        '내지 이미지를 올렸어요',
        '내지 이미지를 올리지 못했어요',
      ),
    [noteId, run],
  )
  const remove = useCallback(
    () => void run('remove', () => deletePaperImage(noteId), '내지 이미지를 지웠어요', '내지 이미지를 지우지 못했어요'),
    [noteId, run],
  )

  const blocked = !connected ? OFFLINE_REASON : busy === 'upload' ? '이미지를 올리는 중이에요' : busy === 'remove' ? '이미지를 지우는 중이에요' : null
  return { busy, blocked, upload, remove }
}

/** 실패 알림의 이유: 서버가 준 이유가 있으면 그대로, 없으면 파일·연결 탓으로 가른다 */
function reason(e: unknown, failed: string): string {
  if (e instanceof ApiError) return e.message
  if (e instanceof ConnectionLost) return `연결이 끊겨 ${failed}. 다시 연결되면 한 번 더 해 주세요.`
  if (e instanceof PaperImageUnreadable) return '이미지를 줄이지 못했어요. 다른 이미지로 해 주세요.'
  if (e instanceof NotAnImage) return '이미지를 열지 못했어요. PNG 이미지로 해 주세요.'
  // 서버 응답이 아닌 오류는 망 문제다(fetch)
  if (e instanceof TypeError) return `연결이 불안정해 ${failed}. 다시 연결되면 한 번 더 해 주세요.`
  return `${failed}. 잠시 뒤 다시 해 주세요.`
}
