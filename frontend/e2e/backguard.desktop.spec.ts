import { test } from '@playwright/test'
import { backGuardFlow, backGuardLeave } from './backguard'

// #413 데스크톱: 브라우저 뒤로도 앱 안 링크처럼 보내지 못한 변경을 묻는다.
test('#413 1280 끊긴 채 그은 뒤 뒤로를 누르면 묻고, 머무르면 남고, 보낸 뒤에는 묻지 않는다', async ({ page }) => backGuardFlow(page))
test('#413 1280 뒤로를 눌러 묻는 창에서 떠나기를 고르면 홈으로 간다', async ({ page }) => backGuardLeave(page))
