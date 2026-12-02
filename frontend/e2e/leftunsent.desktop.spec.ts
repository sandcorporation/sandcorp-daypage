import { expect, test, type Page } from '@playwright/test'
import { createNote, freshKakaoId, Hands, sealedPage, sealNow, todayPage } from './helpers'
import { asksOnUnload, connected, dialogOf } from './leavehistory'

/** 노트를 열고 같은 자리에 겹치지 않는 두 획을 긋는 손을 준비한다 */
async function openAndDraw(page: Page) {
  const request = page.context().request
  const noteId = await createNote(request, { kakaoId: freshKakaoId() })
  await page.goto('/')
  await page.goto(`/note/${noteId}`)
  await connected(page)
  const v = (await page.locator('.page-viewport').boundingBox())!
  const hands = await Hands.on(page)
  const drawBoth = async () => {
    for (const y of [100, 200])
      await hands.mouseStroke([
        { x: v.x + 200, y: v.y + y },
        { x: v.x + 400, y: v.y + y },
      ])
  }
  const saved = async () => (await todayPage(request, noteId)).strokes.length
  await drawBoth()
  await expect.poll(saved, { timeout: 1_500, intervals: [20, 50, 100] }).toBe(2)
  return { request, noteId, drawBoth, saved }
}

const leftNotice = (page: Page) => page.getByRole('status').filter({ hasText: '떠날 때 저장을 확인하지 못한 변경' })

/**
 * #443-5 브라우저만 offline 사건을 내고 소켓은 산 때: 획은 그 소켓으로 서버에 닿고, 서버의 답으로 확인돼 떠나기를 묻지
 * 않는다. #432 같은 자리에 겹쳐 그은 두 획은 한 줄로 보여도 따로 저장·집계된다.
 */
test('#443-5 offline 사건만 나고 소켓이 살아 있으면 서버가 확인해 묻지 않는다, 봉인한 장의 획 수도 같다', async ({ page }) => {
  const { request, noteId, drawBoth, saved } = await openAndDraw(page)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    window.dispatchEvent(new Event('offline'))
  })
  await drawBoth()
  await expect.poll(saved, { timeout: 1_500, intervals: [20, 50, 100] }).toBe(4)
  await expect.poll(() => asksOnUnload(page), { timeout: 1_000, intervals: [20, 50, 100] }).toBe(false)
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  await page.evaluate(() => void delete (navigator as { onLine?: boolean }).onLine)

  await page.goForward()
  await connected(page)
  await expect(leftNotice(page)).toHaveCount(0)

  await sealNow(request, noteId)
  const { strokes } = await sealedPage(request, noteId)
  expect(strokes).toHaveLength(4)
  await page.goto(`/note/${noteId}/history`)
  await expect(page.locator('.history-meta').first()).toContainText('획 4개')
})

test('#443-5 소켓이 닫힌 진짜 끊김에서 두고 떠나면 묻고, 돌아오면 알린다', async ({ page }) => {
  let down = false
  const sockets: { close: () => Promise<void> }[] = []
  await page.routeWebSocket(/\/ws\/notes\//, (socket) => {
    if (down) return void socket.close()
    socket.connectToServer()
    sockets.push(socket)
  })
  const { drawBoth, saved } = await openAndDraw(page)
  down = true
  await Promise.all(sockets.map((s) => s.close()))
  await expect(page.locator('.connection-pill')).toContainText('다시 연결하는 중')
  await drawBoth()
  expect(await asksOnUnload(page)).toBe(true)
  await page.goBack()
  await expect(dialogOf(page)).toContainText('변경 2개')
  await dialogOf(page).getByRole('button', { name: '떠나기' }).click()
  await expect(page).toHaveURL(/\/$/)

  down = false
  await page.goForward()
  await expect(leftNotice(page)).toContainText('변경 2개')
  await connected(page)
  expect(await saved()).toBe(2)
})
