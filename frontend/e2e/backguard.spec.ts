import { test } from './fixtures'
import { backGuardFlow, backGuardLeave } from './backguard'

// #413 폰(390): 홈 링크가 숨겨져 있어 뒤로가 사실상 유일한 길이다. 보내지 못한 변경이 있으면 뒤로도 묻는다.
// #416·#417·#418·#424 는 history 동작만 보고 폭과 무관해 1280(backguard.desktop.spec.ts)에서만 돈다(#437). 폰에서 뒤로가 유일한 길인 #413 두 칸만 남는다.
test.use({ viewport: { width: 390, height: 844 } })

test('#413 390 끊긴 채 그은 뒤 뒤로를 누르면 묻고, 머무르면 남고, 보낸 뒤에는 묻지 않는다', { tag: '@nightly' }, async ({ page }) => backGuardFlow(page))
test('#413 390 뒤로를 눌러 묻는 창에서 떠나기를 고르면 홈으로 간다', { tag: '@nightly' }, async ({ page }) => backGuardLeave(page))
