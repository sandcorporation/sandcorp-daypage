import { expect, test, type Page } from './fixtures'
import { openNote, serverDoc } from './helpers'
import { reconnectNow, restoreServerAfterEach, server } from './server'

// 서버 멈춤 칸(#344, 리뷰 회귀 S 갈래를 줄여 옮김). serial 프로젝트 — 따로 띄운 백엔드(stack.mjs) 하나를 차례로 쓴다.
// 서버를 끊고 다시 붙는 데 드는 시간(웹소켓 다시 연결, 백엔드 다시 띄우기)이 있어 프로젝트 한도를 따로 둔다(playwright.config.ts).
restoreServerAfterEach()

const pill = (page: Page) => page.locator('.connection-pill')
const connected = '실시간 연결됨 · 자동 저장'

async function drawLine(page: Page, dy = 0) {
  const v = (await page.locator('.page-viewport').boundingBox())!
  await page.mouse.move(v.x + 100, v.y + 100 + dy)
  await page.mouse.down()
  await page.mouse.move(v.x + 200, v.y + 150 + dy, { steps: 4 })
  await page.mouse.up()
}

/**
 * 같은 사람의 새 탭으로 열어 서버가 보내 준 문서의 획이 n개일 때까지(이 탭은 그대로 둔다 — 아직 못 보낸 편집을 지우지 않는다).
 * 끊었던 길을 이은 직후에는 DB 연결 풀이 물러나며 다시 붙어(몇 초) 새 탭이 실패할 수 있어 새 탭째로 다시 연다.
 */
async function expectStrokesOnServer(page: Page, n: number, timeout = 5_000) {
  await expect(async () => {
    const other = await page.context().newPage()
    try {
      const doc = serverDoc(other)
      // 이어진 직후의 첫 요청은 풀이 쥔 죽은 연결에 걸려 5xx 로 끝나고(다음 요청은 새 연결로 멀쩡하다) 그 탭은 맞춰지지 않는다.
      // 2초를 다 기다리지 않고 그 5xx 를 보는 즉시 이 탭을 접고 새 탭으로 다시 연다(#437).
      let failed = false
      other.on('response', (res) => {
        if (res.status() >= 500) failed = true
      })
      await other.goto(page.url())
      await expect.poll(() => doc.synced() || failed, { timeout: 2_000 }).toBe(true)
      expect(doc.synced()).toBe(true)
      expect(doc.strokes()).toBe(n)
    } finally {
      await other.close()
    }
  }).toPass({ timeout })
}

test('#260 DB가 멈춘 동안 그린 획은 이어진 뒤 서버에 저장되고 새로고침해도 남는다', async ({ page }) => {
  await openNote(page, { kakaoId: 9301 })
  await expect(pill(page)).toContainText(connected)
  await drawLine(page)
  await expectStrokesOnServer(page, 1)

  await server.dbDown()
  await drawLine(page, 80)
  await server.dbUp()
  await reconnectNow(page)
  await expectStrokesOnServer(page, 2, 15_000)
})

test('#254 redis가 멈춘 동안 새로고침하면 문제 화면이 뜨고, 이어지면 같은 노트가 그대로 열린다', async ({ page }) => {
  await openNote(page, { kakaoId: 9302 })
  await drawLine(page)
  await expectStrokesOnServer(page, 1)

  await server.redisDown()
  await page.reload()
  await expect(page.getByRole('heading', { name: '문제가 생겼어요' })).toBeVisible()
  await server.redisUp()
  await expect(async () => {
    await page.reload()
    await expect(pill(page)).toContainText(connected, { timeout: 2_000 })
  }).toPass({ timeout: 10_000 })
  await expectStrokesOnServer(page, 1)
})

test('#254 DB가 멈춘 동안 노트 이름을 바꾸면 서버 문제라고 알리고 이름은 그대로다', async ({ page }) => {
  await openNote(page, { kakaoId: 9303 })
  const rename = page.getByRole('button', { name: /노트 이름 바꾸기/ })
  await server.dbDown()
  await rename.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('바꾼 이름')
  await page.keyboard.press('Enter')
  await expect(page.getByText('서버에 문제가 생겨 하지 못했어요. 잠시 뒤 다시 해 주세요.')).toBeVisible()
  await server.dbUp()
  await expect(async () => {
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'e2e' })).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 15_000 })
})

test('백엔드가 다시 뜨는 동안 끊겼다고 보이고, 그동안 그린 획은 이어진 뒤 저장된다', async ({ page }) => {
  await openNote(page, { kakaoId: 9304 })
  await expect(pill(page)).toContainText(connected)
  await server.backendStop()
  await expect(pill(page)).not.toContainText(connected, { timeout: 10_000 })
  await drawLine(page)
  await server.backendStart()
  await reconnectNow(page)
  await expect(pill(page)).toContainText(connected, { timeout: 15_000 })
  await expectStrokesOnServer(page, 1, 10_000)
})
