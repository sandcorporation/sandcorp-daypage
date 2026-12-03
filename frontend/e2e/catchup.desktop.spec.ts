import { expect, test } from './fixtures'
import { cuttableSocket, setSealHour } from './cut'
import { createNote, freshKakaoId, kstHour } from './helpers'
import { connected } from './leavehistory'

test.use({ viewport: { width: 1280, height: 800 } })
test.beforeEach(() => test.skip(kstHour() >= 23, 'KST 23시대에는 오늘 안에 더 늦은 봉인 시각을 고를 수 없다'))

// #464 끊긴 사이 주인이 새 페이지 시각을 바꾸면, 다시 연결한 화면이 새로 고침 없이 새 값을 보인다(연결 때 note_page 따라잡기)
test('#464 끊긴 사이 바뀐 새 페이지 시각이 다시 연결하면 알약·카운트다운에 든다', async ({ page }) => {
  const request = page.context().request
  const noteId = await createNote(request, { kakaoId: freshKakaoId() })
  const socket = await cuttableSocket(page)
  await page.goto(`/note/${noteId}`)
  await connected(page)
  const hour = kstHour() + 1
  const label = `새 페이지 ${String(hour).padStart(2, '0')}:00`
  await expect(page.locator('.countdown.is-soon')).toHaveCount(0)

  await socket.cut()
  await setSealHour(request, noteId, hour)
  await expect(page.getByRole('button', { name: label })).toHaveCount(0)
  socket.restore()

  await connected(page)
  await expect(page.getByRole('button', { name: label })).toBeVisible()
  // 새 시각까지 한 시간 안(눈에 띄는 색, 00시간대): 앞 시각(자정)이었다면 한 시간 넘게 남아 있다
  await expect(page.locator('.countdown.is-soon')).toContainText(/^새 페이지까지 00:/)
})
