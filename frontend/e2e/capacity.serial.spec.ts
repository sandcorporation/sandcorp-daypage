import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test'
import { createNote, freshKakaoId } from './helpers'
import { restoreServerAfterEach, server } from './server'

// #412 나간 사람의 연결은 어느 길로 닿든(줄에서 기다리다 들어가는 길, 끊겼다 다시 붙는 새 연결) 「로그인이 풀렸어요」가 아니라
// 「노트에서 나갔어요」로 닫힌다. 정원 1 상태(수용 인원 1명)를 써야 해서 따로 띄운 스택(stack.mjs)에서 돈다.
restoreServerAfterEach()

const connected = '실시간 연결됨 · 자동 저장'

/** 같은 사람이 다른 탭에서 하듯, 이 컨텍스트와 쿠키를 나누지 않는 요청으로 노트에서 나간다. */
async function leaveElsewhere(request: APIRequestContext, kakaoId: number, noteId: string) {
  await request.get(`/auth/dev-login?kakao_id=${kakaoId}&next=/api/me`)
  const csrf = (await request.storageState()).cookies.find((c) => c.name === 'csrftoken')?.value ?? ''
  const res = await request.post(`/api/notes/${noteId}/leave`, { headers: { 'X-CSRFToken': csrf } })
  expect(res.status()).toBe(204)
}

async function guestPage(browser: Browser, baseURL: string | undefined, kakaoId: number): Promise<Page> {
  const context = await browser.newContext({ baseURL })
  await context.request.get(`/auth/dev-login?kakao_id=${kakaoId}&next=/api/me`)
  return context.newPage()
}

test('#412 줄에서 기다리던 사람이 그 사이 나갔으면 차례가 와도 나갔다고 알려 준다', async ({ page, browser, baseURL, request }) => {
  await server.capacityOne()
  const holder = freshKakaoId()
  const noteId = await createNote(page.context().request, { kakaoId: holder, memberLimit: 3 })
  await page.goto(`/note/${noteId}`)
  await expect(page.locator('.connection-pill')).toContainText(connected)

  const guestId = freshKakaoId()
  const guest = await guestPage(browser, baseURL, guestId)
  await guest.goto(`/note/${noteId}`)
  await expect(guest.getByText('사람이 많아 잠시 기다려 주세요')).toBeVisible()

  // 줄에 선 연결은 사람 그룹 밖이라 나감을 알리는 신호를 받지 못한다. 자리가 나서 들어갈 차례에 다시 확인해 안다.
  await leaveElsewhere(request, guestId, noteId)
  await page.close()
  await expect(guest.getByRole('heading', { name: '노트에서 나갔어요' })).toBeVisible()
  await expect(guest.getByRole('heading', { name: /로그인이 풀렸어요/ })).toHaveCount(0)
  await guest.context().close()
})

test('#412 끊긴 사이 다른 탭에서 나갔으면 다시 붙는 새 연결도 나갔다고 알려 준다', async ({ page, request }) => {
  await server.capacityOne()
  const guestId = freshKakaoId()
  let offline = false
  // 연결 번호(1부터) → 서버가 그 연결을 닫은 코드. 옛 연결의 닫힘과 새 연결의 닫힘을 가려 읽는다
  let connections = 0
  const closedBy: Record<number, number> = {}
  // 끊긴 동안은 오가는 것을 끊고, 서버가 보내는 닫힘도 전하지 않는다(옛 연결의 나감 알림이 이 탭에 닿지 않은 꼴)
  await page.routeWebSocket(/\/ws\/notes\//, (ws) => {
    const n = ++connections
    const link = ws.connectToServer()
    ws.onMessage((m) => !offline && link.send(m))
    link.onMessage((m) => !offline && ws.send(m))
    ws.onClose(() => {})
    link.onClose((code, reason) => {
      if (code !== undefined) closedBy[n] = code
      if (!offline) ws.close({ code, reason })
    })
  })
  // 주인은 나갈 수 없으므로 다른 사람이 만든 노트에 들어간다
  const noteId = await createNote(request, { kakaoId: freshKakaoId(), memberLimit: 3 })
  await page.context().request.get(`/auth/dev-login?kakao_id=${guestId}&next=/api/me`)
  await page.goto(`/note/${noteId}`)
  await expect(page.locator('.connection-pill')).toContainText(connected)

  await page.context().setOffline(true)
  offline = true
  await expect(page.getByRole('button', { name: /^오프라인/ })).toBeVisible()
  await leaveElsewhere(request, guestId, noteId)
  // 옛 연결은 서버가 먼저 닫았다(이 탭에는 닿지 않았다). 아래 4412 가 이 닫힘이 아니라 다시 붙는 새 연결의 것임을 가리려는 확인
  await expect.poll(() => closedBy[1]).toBeDefined()
  expect(connections).toBe(1)
  offline = false
  await page.context().setOffline(false)
  await expect.poll(() => closedBy[2]).toBe(4412)
  await expect(page.getByRole('heading', { name: '노트에서 나갔어요' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /로그인이 풀렸어요/ })).toHaveCount(0)
})
