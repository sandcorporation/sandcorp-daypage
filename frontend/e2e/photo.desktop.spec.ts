import { expect, test, type Page } from '@playwright/test'
import { openNote } from './helpers'

// #244 사진 붙이기 실패 문구가 원인에 맞고, 원인이 풀리면 다시 붙인다. #248 서버가 이유를 준 실패는 서버 문구 그대로다.
// e2e 백엔드는 메모리 사진 저장소로 뜨지만 client-config의 photos는 S3 설정만 보므로 켜 준다.

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const png = (name = 'a.png') => ({ name, mimeType: 'image/png', buffer: PNG })

test.beforeEach(async ({ page }) => {
  await page.route('**/api/client-config', async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, json: { ...((await res.json()) as object), photos: true } })
  })
})

/** 도구 막대 「사진」 → 「+ 사진 붙이기」로 파일 고르기를 열어 file을 고른다. */
async function pick(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  const add = page.getByRole('button', { name: '+ 사진 붙이기' })
  if (!(await add.isVisible())) await page.locator('nav.toolbar').getByRole('button', { name: '사진', exact: true }).click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), add.click()])
  await chooser.setFiles(file)
}

const toast = (page: Page, text: string) => page.locator('.toast', { hasText: text })
const photosOnPage = (page: Page) => page.locator('.page-layer.photos img')

test('#244 사진을 고르면 붙고 「사진을 붙였어요」가 뜬다', async ({ page }) => {
  await openNote(page)
  await pick(page, png())
  await expect(toast(page, '사진을 붙였어요')).toBeVisible()
  await expect(photosOnPage(page)).toHaveCount(1)
})

test('#244 사진이 아닌 파일은 「사진을 열지 못했어요」이고 아무것도 붙지 않는다', async ({ page }) => {
  await openNote(page)
  await pick(page, { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') })
  await expect(toast(page, '사진을 열지 못했어요. JPEG·PNG·WebP 사진으로 해 주세요.')).toBeVisible()
  await expect(photosOnPage(page)).toHaveCount(0)
})

test('#244 올리는 중 연결이 끊기면 연결 문구이고, 이어진 뒤 다시 고르면 붙는다', async ({ page }) => {
  await openNote(page)
  await page.route('**/api/notes/*/photos', (route) => route.abort('internetdisconnected'))
  await pick(page, png())
  await expect(toast(page, '연결이 끊겨 사진을 올리지 못했어요. 다시 연결되면 한 번 더 해 주세요.')).toBeVisible()
  await expect(photosOnPage(page)).toHaveCount(0)
  await page.unroute('**/api/notes/*/photos')
  await pick(page, png())
  await expect(toast(page, '사진을 붙였어요')).toBeVisible()
  await expect(photosOnPage(page)).toHaveCount(1)
})

test('#248 서버가 장의 올리기 횟수를 막으면 서버 문구 그대로 뜬다', async ({ page }) => {
  await openNote(page)
  // 화면 문서에는 붙이지 않고 서버 올리기 횟수(12)만 채운다
  const id = new URL(page.url()).pathname.split('/').pop()!
  const csrf = (await page.context().cookies()).find((c) => c.name === 'csrftoken')?.value ?? ''
  const api = page.context().request
  const upload = () => api.post(`/api/notes/${id}/photos`, { data: PNG, headers: { 'Content-Type': 'image/png', 'X-CSRFToken': csrf } })
  // 한꺼번에 보낸다(차례로 13번이면 붐빌 때 3초를 넘는다). 서버는 장 행을 잠그고 세므로 정확히 12번이 된다.
  const first = await Promise.all(Array.from({ length: 12 }, upload))
  expect(first.map((r) => r.status())).toEqual(Array(12).fill(200))
  const over = await upload()
  expect(over.status()).toBe(429)
  expect(((await over.json()) as { detail?: string }).detail).toBe('오늘 페이지에는 사진을 더 올릴 수 없어요.')
  await pick(page, png())
  await expect(toast(page, '오늘 페이지에는 사진을 더 올릴 수 없어요.')).toBeVisible()
  await expect(photosOnPage(page)).toHaveCount(0)
})

test('#434-14 작은 사진의 바깥 손잡이는 사진 테두리를 조금도 덮지 않고, 빼면 되돌릴 수 있다', async ({ page }) => {
  await openNote(page)
  const small = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 100
    c.height = 70
    const g = c.getContext('2d')!
    g.fillStyle = '#c9d6ea'
    g.fillRect(0, 0, 100, 70)
    return c.toDataURL('image/png').split(',')[1]
  })
  await pick(page, { name: 's.png', mimeType: 'image/png', buffer: Buffer.from(small, 'base64') })
  await expect(photosOnPage(page)).toHaveCount(1)
  const frame = page.locator('.photo-frame')
  await expect(frame).toBeVisible()
  const box = (await frame.boundingBox())!
  for (const name of ['옮기기', '빼기', '크기 조절']) {
    const spot = (await page.locator('.photo-frame').getByRole('button', { name: `사진 1 ${name}` }).boundingBox())!
    const x = Math.min(spot.x + spot.width, box.x + box.width) - Math.max(spot.x, box.x)
    const y = Math.min(spot.y + spot.height, box.y + box.height) - Math.max(spot.y, box.y)
    expect(Math.max(0, x - 0.5) * Math.max(0, y - 0.5), name).toBe(0)
  }
  await page.locator('.photo-frame').getByRole('button', { name: '사진 1 빼기' }).click()
  await expect(photosOnPage(page)).toHaveCount(0)
  await toast(page, '사진을 뺐어요').getByRole('button', { name: '되돌리기' }).click()
  await expect(photosOnPage(page)).toHaveCount(1)
})

test('#443-12 「사진을 뺐어요 · 되돌리기」는 목록에서 빼도 뜨고, 다음 내 편집 때 거둔다', async ({ page }) => {
  await openNote(page)
  await pick(page, png())
  await expect(photosOnPage(page)).toHaveCount(1)
  const remove = page.getByRole('button', { name: '사진 1 모두에게서 빼기' })
  const openPanel = () => page.locator('nav.toolbar').getByRole('button', { name: '사진', exact: true }).click()
  if (!(await remove.isVisible())) await openPanel()
  await remove.click()
  await expect(photosOnPage(page)).toHaveCount(0)
  await toast(page, '사진을 뺐어요').getByRole('button', { name: '되돌리기' }).click()
  await expect(photosOnPage(page)).toHaveCount(1)

  if (!(await remove.isVisible())) await openPanel()
  await remove.click()
  await expect(toast(page, '사진을 뺐어요')).toBeVisible()
  // 다음 내 편집(획 하나): 되돌리기 맨 위가 바뀌니 알림을 거둔다
  await page.locator('nav.toolbar').getByRole('button', { name: /^펜/ }).first().click()
  const frame = (await page.locator('.page-frame').boundingBox())!
  await page.mouse.move(frame.x + frame.width / 3, frame.y + frame.height / 4)
  await page.mouse.down()
  await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 4, { steps: 4 })
  await page.mouse.up()
  await expect(toast(page, '사진을 뺐어요')).toHaveCount(0)
})

test('#443-13 사진이 있어도 사진 창을 열면 초점은 「+ 사진 붙이기」에 간다', async ({ page }) => {
  await openNote(page)
  await pick(page, png())
  await expect(photosOnPage(page)).toHaveCount(1)
  const opener = page.locator('nav.toolbar').getByRole('button', { name: '사진', exact: true })
  const add = page.getByRole('button', { name: '+ 사진 붙이기' })
  // 붙인 뒤 창이 열려 있으면 닫고 다시 연다
  if (await add.isVisible()) await page.keyboard.press('Escape')
  await expect(add).toBeHidden()
  await opener.press('Enter')
  await expect(page.getByRole('button', { name: '사진 1 순서 바꾸기' })).toBeVisible()
  await expect(add).toBeFocused()
})
