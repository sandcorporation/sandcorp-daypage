import { expect, test, type Page } from './fixtures'
import { loginAs } from './auth'
import { createNote } from './helpers'
import { connected } from './leavehistory'

// #509 내지 이미지: 올리면 지면 맨 아래 배경으로 보이고, 두 번째 화면(390px)에도 보이며, 지우면 둘 다 사라진다.

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const paperStyle = (page: Page) => page.locator('.page-layer.paper')

test('내지 이미지를 올리면 지면 맨 아래에 보이고 두 번째 화면(390px)에도 보이며 지우면 사라진다', async ({ page, browser }) => {
  const noteId = await createNote(page.context().request)
  await page.goto(`/note/${noteId}`)
  await connected(page)

  // 두 번째 화면: 같은 사람, 폭 390px
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    await loginAs(phone, 9001)
    const second = await phone.newPage()
    await second.goto(`/note/${noteId}`)
    await connected(second)
    await expect(paperStyle(second)).not.toHaveAttribute('style', /paper-image/)

    await page.getByRole('button', { name: '종이' }).click()
    const loaded = page.waitForResponse((r) => /\/paper-image\/[0-9a-f]{32}$/.test(r.url()) && r.status() === 200)
    await page.locator('.paper-image input[type=file]').setInputFiles({ name: 'bg.png', mimeType: 'image/png', buffer: PNG })

    // 올린 화면: 배경이 깔리고 이미지 바이트를 받는다. 다른 화면은 새로 고침 없이 따라 바뀐다
    await expect(paperStyle(page)).toHaveAttribute('style', /paper-image\/[0-9a-f]{32}/)
    expect((await loaded).ok()).toBe(true)
    await expect(paperStyle(second)).toHaveAttribute('style', /paper-image\/[0-9a-f]{32}/)

    // 늦게 연 화면(390px)도 노트 정보에서 같은 배경을 받는다
    await second.reload()
    await expect(paperStyle(second)).toHaveAttribute('style', /paper-image\/[0-9a-f]{32}/)

    await page.getByRole('button', { name: '지우기' }).click()
    await expect(paperStyle(page)).not.toHaveAttribute('style', /paper-image/)
    await connected(second)
    await expect(paperStyle(second)).not.toHaveAttribute('style', /paper-image/)
  } finally {
    await phone.close()
  }
})
