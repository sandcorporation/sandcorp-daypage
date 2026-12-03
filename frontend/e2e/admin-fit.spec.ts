import { expect, test, type Page } from './fixtures'

// #430-6·7 운영자 화면의 좁은 폭 배치. e2e 는 운영자 앱을 띄우지 않아, App·Lists 와 같은 마크업에 admin.css 를 입혀 잰다.
// 아래 마크업의 구조는 admin/src/App.test.tsx 의 #434-12 단언이 묶는다.
test.use({ viewport: { width: 390, height: 844 } })

async function adminPage(page: Page, body: string) {
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width"><body>${body}</body>`)
  await page.addStyleTag({ path: '../admin/src/admin.css' })
}

test('#430 390 운영 탭의 화살표 자리는 탭 글자가 지나가는 칸 바깥이다', { tag: '@nightly' }, async ({ page }) => {
  const tabs = ['현황', '건의함', '노트', '사용자', '운영 기록'].map((t) => `<a href="#" class="tab">${t}</a>`).join('')
  await adminPage(page, `<header class="top"><h1>Daypage 운영</h1><div class="tabs-wrap" data-more="start end"><nav class="tabs">${tabs}</nav></div></header>`)
  const gap = await page.locator('.tabs-wrap').evaluate((wrap) => {
    const box = wrap.getBoundingClientRect()
    const nav = wrap.querySelector('.tabs')!.getBoundingClientRect()
    return {
      left: nav.left - box.left - parseFloat(getComputedStyle(wrap, '::before').width),
      right: box.right - nav.right - parseFloat(getComputedStyle(wrap, '::after').width),
    }
  })
  expect(gap.left).toBeGreaterThanOrEqual(0)
  expect(gap.right).toBeGreaterThanOrEqual(0)
})

test('#430 390 운영 표의 띄어쓰기 없는 긴 이름은 두 줄까지다', { tag: '@nightly' }, async ({ page }) => {
  const row = (name: string) => `<tr><td class="wrap"><a href="#" class="clamp">${name}</a></td><td class="num">2/4</td><td class="num">3</td></tr>`
  const long = '띄어쓰기없이아주길게지은우리동네그림모임노트이름'.repeat(3)
  await adminPage(page, `<div class="table-wrap"><table class="table"><tbody>${row('한줄')}${row(long)}</tbody></table></div>`)
  const [one, two] = await page.locator('.clamp').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
  expect(two).toBeGreaterThan(one * 1.5)
  expect(two).toBeLessThanOrEqual(one * 2 + 1)
})
