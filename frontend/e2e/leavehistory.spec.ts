import { expect, type Page, test } from './fixtures'
import { nightlyFor } from './nightly'
import { askingBack, asksOnUnload, type Before, connected, dialogOf, leaveWhileOffline, WIDTHS } from './leavehistory'

/**
 * #424 떠나기 가드의 history 모양 × 동작 표. 앞 항목 {없음, 앱 안 화면, 다른 문서} × 창에서 {떠나기, 머무르기} × 그다음 {뒤로, 앞으로, 새로고침},
 * 390·1280 두 폭(#426). 칸마다 주소, 우리 창이 뜨는지, 브라우저의 떠나기 확인(beforeunload)이 걸리는지를 본다. 이 흐름의 회귀는 이 표가 잡는다.
 * 여기의 「앞으로」는 노트를 새로 여는 것이다. 문서가 bfcache 에서 되살아나는 복귀는 leavehistory-bfcache.spec.ts.
 */
const CASES: [name: string, before: Before, leftTo: RegExp][] = [
  ['없음', { kind: 'none' }, /\/$/],
  ['앱 안 화면', { kind: 'inApp' }, /\/$/],
  /** 앱이 아닌 문서 하나(백엔드가 주는 JSON) */
  ['다른 문서', { kind: 'document', path: '/api/client-config' }, /\/api\/client-config$/],
]

// 폭마다 다른 것은 입력 방식(터치·마우스)뿐이고 history 동작은 같아, 표 전체는 1280에서만 돈다(#437). 390은 앞 항목 「없음」 줄만 남겨 폰에서도 같은 결과임을 본다.
for (const { width, use } of WIDTHS) {
  test.describe(`${width}`, () => {
    test.use(use)

    for (const [name, before, leftTo] of width === 390 ? CASES.slice(0, 1) : CASES) {
      /** 끊긴 채 「떠나기」를 골라 도착한 뒤. 노트를 내린 다음이라 그 뒤의 이동을 위해 연결을 되살린다 */
      async function left(page: Page) {
        const browserDialogs: string[] = []
        page.on('dialog', (d) => {
          browserDialogs.push(d.type())
          void d.dismiss()
        })
        const { noteUrl } = await askingBack(page, before)
        await leaveWhileOffline(page, before)
        await expect(page).toHaveURL(leftTo)
        await page.unrouteAll()
        await page.context().setOffline(false)
        return { noteUrl, browserDialogs }
      }

      // 도착한 곳 앞에는 이 탭의 빈 첫 문서뿐이다. 남은 항목이 없어 뒤로 한 번에 거기다
      test(`#424 ${width} 앞 ${name} × 떠나기 × 뒤로: 한 번에 앱 앞의 문서로 가고 묻지 않는다`, nightlyFor(width), async ({ page }) => {
        const { browserDialogs } = await left(page)
        await page.goBack()
        await expect(page).toHaveURL('about:blank')
        expect(browserDialogs).toEqual([])
      })

      test(`#424 ${width} 앞 ${name} × 떠나기 × 앞으로: 노트가 열려 머물고, 뒤로 한 번에 떠난 곳이다`, nightlyFor(width), async ({ page }) => {
        const { noteUrl, browserDialogs } = await left(page)
        await page.goForward()
        // 노트가 다 열려 연결된 뒤에도 노트에 있다(남은 가드 항목을 걷으며 되튕기지 않는다)
        await connected(page)
        await expect(page).toHaveURL(noteUrl)
        await expect(dialogOf(page)).toHaveCount(0)
        expect(await asksOnUnload(page)).toBe(false)
        await page.goBack()
        await expect(page).toHaveURL(leftTo)
        expect(browserDialogs).toEqual([])
      })

      test(`#424 ${width} 앞 ${name} × 떠나기 × 새로고침: 도착한 곳을 다시 읽고 묻지 않는다`, nightlyFor(width), async ({ page }) => {
        const { browserDialogs } = await left(page)
        await page.reload()
        await expect(page).toHaveURL(leftTo)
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

      test(`#424 ${width} 앞 ${name} × 머무르기 × 뒤로: 노트에 남아 또 묻는다`, nightlyFor(width), async ({ page }) => {
        const { noteUrl } = await stayed(page)
        await page.goBack()
        await expect(dialogOf(page)).toBeVisible()
        await expect(page).toHaveURL(noteUrl)
        expect(await asksOnUnload(page)).toBe(true)
      })

      test(`#424 ${width} 앞 ${name} × 머무르기 × 앞으로: 갈 곳이 없어 노트에 남고 묻지 않는다`, nightlyFor(width), async ({ page }) => {
        const { noteUrl } = await stayed(page)
        await page.goForward()
        await expect(page).toHaveURL(noteUrl)
        await expect(dialogOf(page)).toHaveCount(0)
        expect(await asksOnUnload(page)).toBe(true)
      })

      test(`#424 ${width} 앞 ${name} × 머무르기 × 새로고침: 브라우저가 묻고, 취소하면 노트에 남는다`, nightlyFor(width), async ({ page }) => {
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
  })
}
