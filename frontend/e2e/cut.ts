import { expect, type APIRequestContext, type Page } from '@playwright/test'

/** 서버 쪽 소켓을 닫고 다시 붙지 못하게 하는 진짜 끊김. `restore`를 부르면 다음 연결부터 붙는다 */
export async function cuttableSocket(page: Page) {
  let down = false
  const sockets: { close: () => Promise<void> }[] = []
  await page.routeWebSocket(/\/ws\/notes\//, (socket) => {
    if (down) return void socket.close()
    socket.connectToServer()
    sockets.push(socket)
  })
  return {
    async cut() {
      down = true
      await Promise.all(sockets.splice(0).map((s) => s.close()))
      await expect(page.locator('.connection-pill')).toContainText('다시 연결하는 중')
    },
    restore: () => void (down = false),
  }
}

/** 만든 사람이 새 페이지 시각을 바꾼다(주인으로 로그인한 request). 돌려주는 것은 응답 */
export async function setSealHour(request: APIRequestContext, noteId: string, hour: number) {
  const csrf = (await request.storageState()).cookies.find((c) => c.name === 'csrftoken')?.value ?? ''
  const res = await request.patch(`/api/notes/${noteId}`, { data: { sealHour: hour }, headers: { 'X-CSRFToken': csrf } })
  expect(res.ok(), `PATCH sealHour ${hour} → ${res.status()}`).toBe(true)
}
