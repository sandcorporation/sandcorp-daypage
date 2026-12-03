import { expect, test } from './fixtures'
import { nightlyFor } from './nightly'
import { fakePeers, openNote } from './helpers'

// #420-7 #420-15 폰 머리: 360·390 에서 단추 줄이 한 줄이고, 아이콘 단추는 눈에 보이는 40px(#443-23) 이고 누르는 자리는 그보다 넓다(위아래 44px).
for (const width of [360, 390]) {
  test.describe(`${width}`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true })

    test(`${width} 머리는 이름 줄과 단추 줄 두 줄이고 아이콘 단추의 누르는 자리가 44px 이다`, nightlyFor(width), async ({ page }, testInfo) => {
      // 접속자가 여럿이어도(얼굴 + 「+n」) 단추 줄이 한 줄이다. 390 은 앞의 얼굴 둘만(spec S38a)
      const setPeers = await fakePeers(page)
      await openNote(page)
      await setPeers(5)
      const header = page.locator('.note-header')
      await expect(page.getByRole('button', { name: '링크 공유' })).toBeVisible()
      // 단추 줄이 셋째 줄로 넘치지 않는다(두 줄 높이: 이름 줄 + 단추 줄)
      const box = (await header.boundingBox())!
      expect(box.height).toBeLessThan(100)
      const tops = await page.locator('.note-header-right').evaluate((el) =>
        [...el.querySelectorAll('.btn, .member-badge')].map((b) => Math.round(b.getBoundingClientRect().top)),
      )
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(10)
      // 아이콘 단추: 중심에서 위·아래 ±21px, 좌·우 ±20px 에 눌러도 그 단추가 받는다
      for (const name of ['기록', '링크 공유']) {
        const b = (await page.getByRole(name === '기록' ? 'link' : 'button', { name, exact: true }).boundingBox())!
        const cx = b.x + b.width / 2
        const cy = b.y + b.height / 2
        const hits = await page.evaluate(
          ([x, y, label]) => {
            const owner = (px: number, py: number) => document.elementFromPoint(px, py)?.closest('a,button')?.getAttribute('aria-label')
            return [owner(x, y - 21), owner(x, y + 21), owner(x - 20, y), owner(x + 20, y), owner(x, y)].map((l) => l === label)
          },
          [cx, cy, name] as const,
        )
        expect(hits, name).toEqual([true, true, true, true, true])
      }
      await page.screenshot({ path: testInfo.outputPath(`phone-header-${width}.png`), clip: { x: 0, y: 0, width, height: 110 } })
    })
  })
}
