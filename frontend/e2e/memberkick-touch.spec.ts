import { expect, request, test } from './fixtures'
import { createNote, freshKakaoId } from './helpers'

// #451 터치는 pointerup 뒤에 초점·click이 온다. 그 차례는 실제 브라우저의 탭에서만 나온다.
test('#451 390 터치: 내보내기 확인을 연 채 다른 줄 「내보내기」를 한 번 누르면 그 줄 확인으로 옮겨 간다', { tag: '@nightly' }, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const ownerId = freshKakaoId()
  const noteId = await createNote(page.context().request, { kakaoId: ownerId, memberLimit: 3 })
  for (let i = 0; i < 2; i++) {
    const guest = await request.newContext({ baseURL })
    await guest.get(`/auth/dev-login?kakao_id=${freshKakaoId()}&next=/api/me`)
    expect((await guest.get(`/api/notes/${noteId}`)).ok()).toBe(true)
    await guest.dispose()
  }
  await page.goto(`/note/${noteId}`)
  await page.getByRole('button', { name: /^참여 / }).tap()
  const dialog = page.getByRole('dialog', { name: '참여자와 정원' })
  const kick = dialog.getByRole('button', { name: /(?<!확인) 내보내기$/ })
  const confirm = dialog.getByRole('button', { name: / 내보내기 확인$/ })
  await expect(kick).toHaveCount(2)
  const second = (await kick.nth(1).getAttribute('aria-label'))!
  await kick.first().tap()
  await expect(confirm).toBeVisible()
  await dialog.getByRole('button', { name: second, exact: true }).tap()
  await expect(confirm).toHaveAccessibleName(`${second} 확인`)
})
