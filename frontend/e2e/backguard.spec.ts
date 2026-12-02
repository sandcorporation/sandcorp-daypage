import { test } from '@playwright/test'
import { backGuardFirstEntry, backGuardFlow, backGuardForwardAfterLeave, backGuardLeave, backGuardStayAfterSent, backGuardTwice } from './backguard'

// #413 폰(390): 홈 링크가 숨겨져 있어 뒤로가 사실상 유일한 길이다. 보내지 못한 변경이 있으면 뒤로도 묻는다.
test.use({ viewport: { width: 390, height: 844 } })

test('#413 390 끊긴 채 그은 뒤 뒤로를 누르면 묻고, 머무르면 남고, 보낸 뒤에는 묻지 않는다', async ({ page }) => backGuardFlow(page))
test('#413 390 뒤로를 눌러 묻는 창에서 떠나기를 고르면 홈으로 간다', async ({ page }) => backGuardLeave(page))
test('#416 390 창을 띄운 채 모두 보내졌다면 머무르기 뒤 뒤로 한 번에 앞 화면이다', async ({ page }) => backGuardStayAfterSent(page))
test('#417 390 창이 뜬 채 뒤로를 또 눌러도 노트에 남고, 떠나기를 골라야 앞 화면이다', async ({ page }) => backGuardTwice(page))
test('#418 390 앞 항목이 없는 노트에서 떠나기를 고르면 첫 화면으로 간다', async ({ page }) => backGuardFirstEntry(page))
test('#424 390 첫 항목 노트에서 떠난 뒤 앞으로 돌아오면 노트가 머문다', async ({ page }) => backGuardForwardAfterLeave(page))
