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
 * 않는다.
 */
test('#443-5 offline 사건만 나고 소켓이 살아 있으면 서버가 확인해 묻지 않는다', async ({ page }) => {
  const { drawBoth, saved } = await openAndDraw(page)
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
  expect(await saved()).toBe(4)
})

// #432 #443-7 같은 자리에 겹쳐 그은 획은 한 줄로 보여도 따로 저장·집계·그려진다
test('#443-7 봉인한 장의 기록 「획 n개」와 장 보기가 그린 획 수가 같다', async ({ page }) => {
  const { request, noteId, drawBoth, saved } = await openAndDraw(page)
  await drawBoth()
  await expect.poll(saved, { timeout: 1_500, intervals: [20, 50, 100] }).toBe(4)
  await sealNow(request, noteId)
  await sealedPage(request, noteId)
  await page.goto(`/note/${noteId}/history`)
  const item = page.locator('.history-item').first()
  await expect(item).toContainText('획\u00a04개')
  await item.click()
  await expect(page.locator('canvas[data-strokes]')).toHaveAttribute('data-strokes', '4')
})

/** 서버 쪽 소켓을 닫고 다시 붙지 못하게 하는 진짜 끊김. `restore`를 부르면 다음 연결부터 붙는다 */
async function cuttableSocket(page: Page) {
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
      await Promise.all(sockets.map((s) => s.close()))
      await expect(page.locator('.connection-pill')).toContainText('다시 연결하는 중')
    },
    restore: () => void (down = false),
  }
}

test('#443-6 끊긴 채 새로고침해 떠나도 돌아온 화면이 알린다', async ({ page }) => {
  const socket = await cuttableSocket(page)
  const { drawBoth, saved } = await openAndDraw(page)
  await socket.cut()
  await drawBoth()
  socket.restore()
  page.once('dialog', (d) => void d.accept())
  await page.reload()
  await expect(leftNotice(page)).toContainText('변경이 있었어요')
  await connected(page)
  expect(await saved()).toBe(2)
})

test('#443-5 소켓이 닫힌 진짜 끊김에서 두고 떠나면 묻고, 돌아오면 알린다', async ({ page }) => {
  const socket = await cuttableSocket(page)
  const { drawBoth, saved } = await openAndDraw(page)
  await socket.cut()
  await drawBoth()
  expect(await asksOnUnload(page)).toBe(true)
  await page.goBack()
  await expect(dialogOf(page)).toContainText('확인하지 못한 변경이 있어요')
  await dialogOf(page).getByRole('button', { name: '떠나기' }).click()
  await expect(page).toHaveURL(/\/$/)

  socket.restore()
  await page.goForward()
  await expect(leftNotice(page)).toContainText('변경이 있었어요')
  await connected(page)
  expect(await saved()).toBe(2)
})
