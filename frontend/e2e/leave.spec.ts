import { expect, test } from '@playwright/test'
import { createNote, freshKakaoId } from './helpers'

// #185 참여자가 스스로 나간다: 확인 뒤 홈으로 가고, 같은 링크로 다시 들어올 수 있다. 주인에게는 나가기가 없다.
test('#185 참여자가 노트에서 나가면 홈으로 가고, 같은 링크로 다시 들어온다', async ({ page, request }) => {
  const ownerId = freshKakaoId()
  const noteId = await createNote(request, { kakaoId: ownerId, memberLimit: 3 })
  await page.context().request.get(`/auth/dev-login?kakao_id=${freshKakaoId()}&next=/api/me`)
  await page.goto(`/note/${noteId}`)
  const badge = page.getByRole('button', { name: /^참여 2 / })
  await badge.click()
  await page.getByRole('button', { name: '노트에서 나가기' }).click()
  const confirm = page.getByRole('alertdialog')
  await expect(confirm.getByRole('button', { name: '취소' })).toBeFocused()
  await confirm.getByRole('button', { name: '나가기' }).click()
  await expect(page.getByRole('heading', { name: '새 노트 만들기' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '노트에서 나갔어요' })).toBeAttached()
  await expect(page.getByRole('link', { name: /e2e/ })).toHaveCount(0)

  await page.goto(`/note/${noteId}`)
  await expect(page.getByRole('button', { name: /^참여 2 / })).toBeVisible()
})

test('#185 주인은 나갈 수 없다: 참여 창에 삭제만 있다', async ({ page }) => {
  const noteId = await createNote(page.context().request, { kakaoId: freshKakaoId() })
  await page.goto(`/note/${noteId}`)
  await page.getByRole('button', { name: /^참여 / }).click()
  await expect(page.getByRole('button', { name: '이 노트 삭제' })).toBeVisible()
  await expect(page.getByRole('button', { name: '노트에서 나가기' })).toHaveCount(0)
})
