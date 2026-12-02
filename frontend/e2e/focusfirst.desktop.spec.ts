import { expect, test } from '@playwright/test'
import { apiAs, createNote, freshKakaoId } from './helpers'

// #433 되돌리기 어려운 내보내기가 Enter 연타로 이어지지 않고, 창은 열리면 첫 조작 칸에 초점이 간다.
test('#433 키보드로 내보낸 뒤 Enter를 더 눌러도 둘째 사람은 그대로다', async ({ page, browser, baseURL }) => {
  const owner = freshKakaoId()
  const noteId = await createNote(page.context().request, { kakaoId: owner, memberLimit: 3 })
  const guests = await browser.newContext({ baseURL })
  for (const guest of [freshKakaoId(), freshKakaoId()]) await (await apiAs(guests, guest))('GET', `/api/notes/${noteId}`)
  await guests.close()
  await page.goto(`/note/${noteId}`)
  await page.getByRole('button', { name: /^참여 / }).press('Enter')
  const dialog = page.getByRole('dialog', { name: '참여자와 정원' })
  const kicks = dialog.getByRole('button', { name: /(?<!확인) 내보내기$/ })
  await expect(kicks).toHaveCount(2)
  await kicks.first().press('Enter')
  await page.keyboard.press('Enter')
  await expect(dialog.getByText('참여자 2명')).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(kicks).toHaveCount(1)
  await expect(dialog.getByRole('button', { name: / 내보내기 확인$/ })).toHaveCount(0)
})

test('#433 새 페이지 시각·건의 창은 열리면 첫 조작 칸에 초점이 간다', async ({ page }) => {
  const noteId = await createNote(page.context().request, { kakaoId: freshKakaoId() })
  await page.goto(`/note/${noteId}`)
  await page.getByRole('button', { name: /^새 페이지 \d/ }).press('Enter')
  await expect(page.getByRole('combobox', { name: '새 페이지 시각(정각)' })).toBeFocused()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /건의$/ }).press('Enter')
  await expect(page.getByRole('textbox', { name: '건의 내용' })).toBeFocused()
})
