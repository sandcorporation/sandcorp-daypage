import { expect, type Page, test } from '@playwright/test'
import { apiAs, freshKakaoId, Hands } from './helpers'

/**
 * #424 떠나기 가드의 history 모양 × 동작 표. 앞 항목 {없음, 앱 안 화면, 다른 문서} × 창에서 {떠나기, 머무르기} × 그다음 {뒤로, 앞으로, 새로고침}.
 * 칸마다 주소, 우리 창이 뜨는지, 브라우저의 떠나기 확인(beforeunload)이 걸리는지를 본다. 이 흐름의 회귀는 이 표가 잡는다.
 */
test.use({ viewport: { width: 390, height: 844 } })

type Before = '없음' | '앱 안 화면' | '다른 문서'
/** 앱이 아닌 문서 하나(백엔드가 주는 JSON) */
const OTHER = '/api/client-config'

const dialogOf = (page: Page) => page.getByRole('alertdialog', { name: '아직 보내지 못한 변경이 있어요' })
/** 지금 화면이 탭 닫기·새로고침에 브라우저 확인을 거는지 */
const asksOnUnload = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
const connected = (page: Page) => expect(page.locator('.connection-pill')).toContainText('실시간 연결됨 · 자동 저장')

/** 앞 항목을 만들고 노트를 열어, 끊긴 채 획 하나를 긋고 뒤로를 눌러 창을 띄운다 */
async function askingBack(page: Page, before: Before) {
  const owner = await apiAs(page.context(), freshKakaoId())
  const note = (await owner('POST', '/api/notes', { name: '기록 표', memberLimit: 2 })) as { id: string }
  const noteUrl = new RegExp(`/note/${note.id}$`)
  if (before === '앱 안 화면') {
    await page.goto('/')
    await page.getByRole('link', { name: /기록 표/ }).click()
  } else {
    if (before === '다른 문서') await page.goto(OTHER)
    await page.goto(`/note/${note.id}`)
  }
  await connected(page)
  await page.context().setOffline(true)
  await expect(page.getByRole('button', { name: /^오프라인/ })).toBeVisible()
  const v = (await page.locator('.page-viewport').boundingBox())!
  await (await Hands.on(page)).penStroke([
    { x: v.x + 100, y: v.y + 100 },
    { x: v.x + 200, y: v.y + 150 },
  ])
  await page.goBack()
  await expect(dialogOf(page)).toBeVisible()
  return { noteUrl }
}

const LEFT_TO: Record<Before, RegExp> = { '없음': /\/$/, '앱 안 화면': /\/$/, '다른 문서': /\/api\/client-config$/ }

for (const before of ['없음', '앱 안 화면', '다른 문서'] as const) {
  /** 「떠나기」를 골라 도착한 뒤. 도착지를 읽을 수 있게 고르기 직전에 연결을 되살린다 */
  async function left(page: Page) {
    const browserDialogs: string[] = []
    page.on('dialog', (d) => {
      browserDialogs.push(d.type())
      void d.dismiss()
    })
    const { noteUrl } = await askingBack(page, before)
    await page.context().setOffline(false)
    await dialogOf(page).getByRole('button', { name: '떠나기' }).click()
    await expect(page).toHaveURL(LEFT_TO[before])
    return { noteUrl, browserDialogs }
  }

  // 도착한 곳 앞에는 이 탭의 빈 첫 문서뿐이다. 남은 항목이 없어 뒤로 한 번에 거기다
  test(`#424 앞 ${before} × 떠나기 × 뒤로: 한 번에 앱 앞의 문서로 가고 묻지 않는다`, async ({ page }) => {
    const { browserDialogs } = await left(page)
    await page.goBack()
    await expect(page).toHaveURL('about:blank')
    expect(browserDialogs).toEqual([])
  })

  test(`#424 앞 ${before} × 떠나기 × 앞으로: 노트가 열려 머물고, 뒤로 한 번에 떠난 곳이다`, async ({ page }) => {
    const { noteUrl, browserDialogs } = await left(page)
    await page.goForward()
    // 노트가 다 열려 연결된 뒤에도 노트에 있다(남은 가드 항목을 걷으며 되튕기지 않는다)
    await connected(page)
    await expect(page).toHaveURL(noteUrl)
    await expect(dialogOf(page)).toHaveCount(0)
    expect(await asksOnUnload(page)).toBe(false)
    await page.goBack()
    await expect(page).toHaveURL(LEFT_TO[before])
    expect(browserDialogs).toEqual([])
  })

  test(`#424 앞 ${before} × 떠나기 × 새로고침: 도착한 곳을 다시 읽고 묻지 않는다`, async ({ page }) => {
    const { browserDialogs } = await left(page)
    await page.reload()
    await expect(page).toHaveURL(LEFT_TO[before])
    expect(await asksOnUnload(page)).toBe(false)
    expect(browserDialogs).toEqual([])
  })

  /** 「머무르기」를 골라 노트에 남은 뒤(획은 아직 못 보냈다) */
  async function stayed(page: Page) {
    const { noteUrl } = await askingBack(page, before)
    await dialogOf(page).getByRole('button', { name: '머무르기' }).click()
    await expect(dialogOf(page)).toHaveCount(0)
    await expect(page).toHaveURL(noteUrl)
    return { noteUrl }
  }

  test(`#424 앞 ${before} × 머무르기 × 뒤로: 노트에 남아 또 묻는다`, async ({ page }) => {
    const { noteUrl } = await stayed(page)
    await page.goBack()
    await expect(dialogOf(page)).toBeVisible()
    await expect(page).toHaveURL(noteUrl)
    expect(await asksOnUnload(page)).toBe(true)
  })

  test(`#424 앞 ${before} × 머무르기 × 앞으로: 갈 곳이 없어 노트에 남고 묻지 않는다`, async ({ page }) => {
    const { noteUrl } = await stayed(page)
    await page.goForward()
    await expect(page).toHaveURL(noteUrl)
    await expect(dialogOf(page)).toHaveCount(0)
    expect(await asksOnUnload(page)).toBe(true)
  })

  test(`#424 앞 ${before} × 머무르기 × 새로고침: 브라우저가 묻고, 취소하면 노트에 남는다`, async ({ page }) => {
    const { noteUrl } = await stayed(page)
    const asked = page.waitForEvent('dialog')
    // 확인 창이 떠 있는 동안 evaluate 가 돌아오지 않아, 새로고침은 다음 차례로 미룬다
    await page.evaluate(() => void requestAnimationFrame(() => window.location.reload()))
    const browserDialog = await asked
    expect(browserDialog.type()).toBe('beforeunload')
    await browserDialog.dismiss()
    await expect(page).toHaveURL(noteUrl)
    await expect(dialogOf(page)).toHaveCount(0)
    expect(await asksOnUnload(page)).toBe(true)
  })
}
