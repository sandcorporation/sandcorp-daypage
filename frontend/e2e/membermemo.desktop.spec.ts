import { expect, test } from '@playwright/test'
import { apiAs, createNote, freshKakaoId } from './helpers'

// #435 주인만 보는 참여자 메모: 주인이 쓰면 다시 열어도 남고, 참여자의 화면·응답에는 없다.
test('#435 주인이 쓴 참여자 메모는 주인에게만 남는다', async ({ page, browser, baseURL }) => {
  const noteId = await createNote(page.context().request, { kakaoId: freshKakaoId(), memberLimit: 3 })
  const guests = await browser.newContext({ baseURL })
  const asGuest = await apiAs(guests, freshKakaoId())
  await asGuest('GET', `/api/notes/${noteId}`)
  await page.goto(`/note/${noteId}`)
  await page.getByRole('button', { name: /^참여 / }).click()
  const memo = page.getByRole('dialog', { name: '참여자와 정원' }).getByRole('textbox', { name: / 메모\(나만 봄\)$/ })
  await memo.fill('아침 단골')
  await memo.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: '메모 저장' })).toHaveCount(1)
  await page.reload()
  await page.getByRole('button', { name: /^참여 / }).click()
  await expect(memo).toHaveValue('아침 단골')

  const guest = await guests.newPage()
  await guest.goto(`/note/${noteId}`)
  await guest.getByRole('button', { name: /^참여 / }).click()
  await expect(guest.getByRole('button', { name: '노트에서 나가기' })).toBeVisible()
  await expect(guest.getByRole('textbox', { name: /메모/ })).toHaveCount(0)
  await expect(guest.getByText('아침 단골')).toHaveCount(0)
  await guests.close()
})
