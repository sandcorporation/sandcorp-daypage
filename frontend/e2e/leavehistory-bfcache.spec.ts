import { expect, test } from './fixtures'
import { askingBack, asksOnUnload, type Before, dialogOf, leaveWhileOffline, WIDTHS } from './leavehistory'

/**
 * #426 「떠나기」로 다른 문서에 간 뒤, 노트 문서가 bfcache 에서 되살아나는(pageshow persisted) 복귀. 새로 여는 복귀는 leavehistory.spec.ts.
 * Playwright 는 bfcache 를 끄고 headless shell 은 지원하지 않아, 전체 Chromium 을 그 끔 없이 띄운다(작업자를 따로 쓴다).
 * Chromium 은 떠날 때 보던 항목(가드였던 것)으로 돌아와야 되살리므로 두 칸 앞으로 간다.
 */
test.use({ channel: 'chromium', launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] } })

const OTHER: Before = { kind: 'document', path: '/robots.txt' }
type Marked = Window & { kept?: boolean; persisted?: boolean }

// bfcache 는 폰 브라우저에서 더 흔해 390 하나로 본다(1280 판은 같은 단언의 되풀이였다, #437).
for (const { width, use } of WIDTHS.filter((w) => w.width === 390)) {
  test.describe(`${width}`, () => {
    test.use(use)

    test(`#426 ${width} 앞 다른 문서 × 떠나기 × bfcache 복귀: 다시 무장해 뒤로에 묻고, 「떠나기」가 또 앞 문서에 닿는다`, { tag: '@nightly' }, async ({ page }) => {
      const { noteUrl } = await askingBack(page, OTHER)
      await page.evaluate(() => {
        const w = window as Marked
        w.kept = true
        window.addEventListener('pageshow', (e) => (w.persisted = e.persisted))
      })
      await leaveWhileOffline(page, OTHER)
      await expect(page).toHaveURL(/\/robots\.txt$/)

      await page.evaluate(() => window.history.go(2))
      await expect(page).toHaveURL(noteUrl)
      // 새로 연 것이 아니라 떠난 문서가 되살아났다
      await page.waitForFunction(() => (window as Marked).persisted === true && (window as Marked).kept === true)
      await expect(dialogOf(page)).toHaveCount(0)
      expect(await asksOnUnload(page)).toBe(true)

      await page.goBack({ waitUntil: 'commit' })
      await expect(dialogOf(page)).toBeVisible()
      await expect(page).toHaveURL(noteUrl)
      expect(await asksOnUnload(page)).toBe(true)

      await leaveWhileOffline(page, OTHER)
      await expect(page).toHaveURL(/\/robots\.txt$/)
    })
  })
}
