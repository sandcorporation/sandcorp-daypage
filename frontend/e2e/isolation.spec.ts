import { test } from './fixtures'
import { expectClean, pollute, polluteUnsent } from './isolation'

// 문맥 재사용(#437)의 격리 깨짐 검사. 짝 칸은 같은 일꾼에서 차례로 돈다(serial). 설명은 isolation.ts.
test.describe.configure({ mode: 'serial' })
// 문맥 재사용(E2E_REUSE=1)이 꺼진 실행에서는 새는 것이 없어 건너뛴다
test.beforeEach(({ browserName }, info) => test.skip(browserName === 'chromium' && !info.project.use.reuseContext, '문맥 재사용이 꺼진 실행'))

test('#437 앞 칸: 쿠키·저장소·route·초기화 스크립트·뷰포트·끊긴 망 등을 남긴다', async ({ page }) => pollute(page))
test('#437 다음 칸: 앞 칸이 남긴 것이 하나도 보이지 않는다', async ({ page }, info) => expectClean(page, info))
test('#437 앞 칸: 보내지 못한 변경과 떠남 확인을 쥔 채 끝난다', async ({ page }) => polluteUnsent(page))
test('#437 다음 칸: 떠남 확인이 걸려 있던 앞 칸에도 다음 칸은 깨끗하게 열린다', async ({ page }, info) => expectClean(page, info))
