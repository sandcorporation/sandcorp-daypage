import { test } from './fixtures'
import { Hands, lockView, openNote, rotateButton } from './helpers'
import { expectNeighborWins, expectRotatedHandleResizes } from './neighborBoxes'

// #342·#349 터치: 고른 상자의 폭 손잡이(보이는 몸·넓힌 영역)가 오른쪽에 붙은 상자의 글을 가로채지 않는다.
for (const width of [390, 820]) {
  test.describe(`${width}`, () => {
    test.use({ viewport: { width, height: width === 820 ? 1180 : 844 } })
    for (const gap of [0, 6]) {
      test(`#342 ${width} 터치, 간격 ${gap}px: 붙은 오른쪽 상자의 왼쪽 글을 누르면 그 상자에 쓰고, 끌어도 왼쪽 상자 폭은 그대로다`, { tag: '@nightly' }, async ({ page }) => {
        const saved = await openNote(page)
        if (width === 390) await lockView(page)
        const hands = await Hands.on(page)
        await page.getByRole('button', { name: /^글씨/ }).first().tap()
        await expectNeighborWins(page, saved, { tap: (p) => hands.fingerTap(p), drag: (f, t) => hands.fingerDrag(f, t, 6) }, gap)
      })
    }
    // #349 보이는 폭 손잡이 몸이 붙은 상자 글 왼쪽 1~6px를 덮어 그 누름을 가져갔다
    for (const gap of [0, 3]) {
      for (const at of [1, 4]) {
        test(`#349 ${width} 터치, 간격 ${gap}px: 오른쪽 상자 글 왼쪽 ${at}px를 누르면 그 상자에 쓰고, 끌어도 왼쪽 상자 폭은 그대로다`, { tag: '@nightly' }, async ({ page }) => {
          const saved = await openNote(page)
          if (width === 390) await lockView(page)
          const hands = await Hands.on(page)
          await page.getByRole('button', { name: /^글씨/ }).first().tap()
          await expectNeighborWins(page, saved, { tap: (p) => hands.fingerTap(p), drag: (f, t) => hands.fingerDrag(f, t, 6) }, gap, at)
        })
      }
    }
    test(`#349 ${width} 터치, 보기 180°: ⠿가 오른쪽에 서도 폭 손잡이 가운데를 끌면 폭이 바뀐다`, { tag: '@nightly' }, async ({ page }) => {
      const saved = await openNote(page)
      const hands = await Hands.on(page)
      await page.getByRole('button', { name: /^글씨/ }).first().tap()
      await expectRotatedHandleResizes(
        page,
        saved,
        { tap: (p) => hands.fingerTap(p), drag: (f, t) => hands.fingerDrag(f, t, 6) },
        async () => (await rotateButton(page, '화면 시계 방향으로 돌리기')).tap(),
      )
    })
  })
}
