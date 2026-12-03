import { expect, test as base } from '@playwright/test'

export * from '@playwright/test'

/**
 * 모든 spec 이 `@playwright/test` 대신 여기서 `test` 를 가져온다(oxlint 가 막는다, .oxlintrc.json).
 *
 * 설정의 `reuseContext`(#437)로 한 일꾼 안의 칸들이 브라우저 문맥 하나를 이어 쓴다: 칸마다 문맥·renderer 를 새로 만드는 0.4~0.5초를 아낀다.
 * Playwright 는 칸 사이에 쿠키·캐시·localStorage·IndexedDB·service worker·추가 탭·route·바인딩·초기화 스크립트·뷰포트·에뮬레이션을 되돌린다.
 * 되돌리지 않는 것(꺼진 망, 추가 헤더, 권한, 위치, window.name, sessionStorage, Cache API, OPFS, 전체 화면, 이동 기록)은 아래 자동 고정 장치가 맡고,
 * 이동 기록(뒤로·앞으로)처럼 되돌릴 수 없는 것에 기대는 칸은 새 문맥으로 도는 프로젝트로 뺀다(e2e/reuse.ts).
 * 앞 칸이 남긴 것이 보이면 시험 시작에서 바로 실패한다. 그 검사가 실제로 새는 것을 잡는지는 isolation.spec.ts 의 짝 칸이 본다.
 */
export const test = base.extend<{ cleanSlate: void }>({
  cleanSlate: [
    async ({ context, page }, use, info) => {
      // 시작 화면 크기를 보고서에 남긴다(어느 폭 칸인지 보고서만으로 센다, MATRIX-CUT.md)
      const size = page.viewportSize()
      if (size) info.annotations.push({ type: 'viewport', description: `${size.width}x${size.height}` })
      const leaks: string[] = []
      if ((await context.cookies()).length) leaks.push('쿠키')
      if (context.pages().length !== 1) leaks.push(`탭 ${context.pages().length}개`)
      if (page.url() !== 'about:blank') leaks.push(`주소 ${page.url()}`)
      if (await page.evaluate(() => window.name)) leaks.push('window.name')
      expect(leaks, '앞 칸이 남긴 것: 문맥 재사용 격리가 깨졌다(e2e/fixtures.ts)').toEqual([])

      await use()

      // 칸 끝: Playwright 가 되돌리지 않는 것. 칸이 페이지를 닫았거나 죽였으면 건너뛴다
      await Promise.allSettled([
        page.evaluate(async () => {
          // 보내지 못한 변경이 걸어 둔 떠남 확인(beforeunload)이 문맥 되돌리기의 about:blank 이동을 막지 못하게, 앱보다 먼저 도는 캡처 단계 걸이로 끊는다
          addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true)
          sessionStorage.clear()
          window.name = ''
          if (document.fullscreenElement) await document.exitFullscreen()
          // Cache API·origin 전용 파일 저장소(OPFS): 앱은 쓰지 않지만 Playwright 가 비우지 않는다
          await Promise.all((await caches.keys()).map((k) => caches.delete(k)))
          const root = await navigator.storage.getDirectory()
          for await (const name of root.keys()) await root.removeEntry(name, { recursive: true })
        }),
        context.setOffline(false),
        context.setExtraHTTPHeaders({}),
        context.clearPermissions(),
        context.setGeolocation(null),
      ])
    },
    { auto: true },
  ],
})
