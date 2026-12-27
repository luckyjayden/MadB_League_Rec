import { expect, test, type Page } from '@playwright/test'
import { expectScore, longPress, ready, signIn, todayGame } from './helpers'

test.use({ viewport: { width: 844, height: 390 } })

async function startRecording(page: Page, gameId: string, side: '블랙' | '화이트') {
  await page.goto(`/games/${gameId}`)
  await page.getByRole('button', { name: '기록 시작하기' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: new RegExp(side) })
    .click()
  await page.waitForURL(/\/record\?side=/)
  await expect(page.getByRole('grid', { name: '기록 입력' })).toBeVisible()
}

test('두 기록자가 실시간으로 기록하고, 오프라인 입력도 유실 없이 반영된 뒤 경기가 확정된다', async ({
  context,
}) => {
  const black = await context.newPage()
  await ready(black)
  const g = await todayGame(black, 1)
  expect(g.recorders).toHaveLength(2)
  await signIn(black, g.recorders[0]!)
  await startRecording(black, g.gameId, '블랙')

  const white = await context.newPage()
  await ready(white)
  await signIn(white, g.recorders[1]!)
  await startRecording(white, g.gameId, '화이트')
  await expect(black.getByText('상대 기록자 연결됨')).toBeVisible({ timeout: 10_000 })

  // 탭 +1 → 상대 화면 반영
  const firstFg2 = () =>
    black
      .getByRole('grid')
      .getByRole('button', { name: /2점 \d+\./ })
      .first()
  await firstFg2().click()
  await expectScore(black, 2, 0)
  await expectScore(white, 2, 0)

  // 길게 누르는 도중 떼면 변화 없음, 0.5초 이상이면 −1
  await longPress(black, /2점 1\./, 320)
  await black.waitForTimeout(300)
  await expectScore(black, 2, 0)
  await longPress(black, /2점 1\./, 650)
  await expectScore(black, 0, 0)
  await expectScore(white, 0, 0)
  // 0 아래로는 내려가지 않음
  await longPress(black, /2점 0\./, 650)
  await expectScore(black, 0, 0)

  // 실행 취소
  await firstFg2().click()
  await black
    .getByRole('grid')
    .getByRole('button', { name: /3점 0\./ })
    .first()
    .click()
  await expectScore(black, 5, 0)
  await black.getByRole('button', { name: '되돌리기' }).click()
  await expectScore(black, 2, 0)
  await expectScore(white, 2, 0)

  // 오프라인: 입력은 계속 받고 미전송 건수 표시, 상대에게는 아직 안 보임
  // 앞선 입력이 모두 전송된 뒤(미전송 0건) 연결을 끊는다
  await expect(black.getByText('● 연결됨', { exact: true })).toBeVisible({ timeout: 15_000 })
  await black.evaluate(() => window.__madb!.dev.setSimulatedOffline(true))
  for (let i = 0; i < 3; i++)
    await black
      .getByRole('grid')
      .getByRole('button', { name: /1점 \d+\./ })
      .first()
      .click()
  await expectScore(black, 5, 0)
  await expect(black.getByText('오프라인 · 미전송 3건')).toBeVisible()
  await expect(white.getByText('상대 기록자 연결 끊김')).toBeVisible({ timeout: 15_000 })
  await expectScore(white, 2, 0)

  // 재연결: 순서대로 전송되고 양쪽 값 일치
  await black.evaluate(() => window.__madb!.dev.setSimulatedOffline(false))
  await expect(black.getByText('● 연결됨', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expectScore(white, 5, 0)

  // 화이트 득점 + 팀파울
  await white
    .getByRole('grid')
    .getByRole('button', { name: /3점 \d+\./ })
    .first()
    .click()
  await white
    .getByRole('grid')
    .getByRole('button', { name: /파울 \d+\./ })
    .first()
    .click()
  await expectScore(black, 5, 3)

  // 한쪽만 종료 → 대기, 양쪽 종료 → 확정
  await black.getByRole('button', { name: '기록 종료' }).click()
  await black.getByRole('dialog').getByRole('button', { name: '종료하고 확정' }).click()
  await expect(black.getByRole('heading', { name: '상대 기록 종료 대기 중' })).toBeVisible()
  await expect(black.getByRole('dialog').getByRole('button', { name: '나가기' })).toBeVisible()
  await expect(black.getByText('기록 중 상태로 남습니다')).toBeVisible()
  await white.getByRole('button', { name: '기록 종료' }).click()
  await white.getByRole('dialog').getByRole('button', { name: '종료하고 확정' }).click()
  await expect(white.getByRole('heading', { name: '경기 확정' })).toBeVisible()
  await expect(black.getByRole('heading', { name: '경기 확정' })).toBeVisible({ timeout: 15_000 })

  // 경기 룸에 결과 반영
  await white.getByRole('button', { name: '경기 결과 보기' }).click()
  await expect(white.getByText('확정', { exact: true }).filter({ visible: true }).first()).toBeVisible()
  await expect(
    white.getByRole('region', { name: '스코어보드' }).getByText('승', { exact: true }),
  ).toBeVisible()
})

test('배정되지 않은 사용자는 기록을 시작할 수 없다', async ({ page }) => {
  await ready(page)
  const g = await todayGame(page, 2)
  await signIn(page, '00000000-0000-4000-8000-000000001039')
  await page.goto(`/games/${g.gameId}`)
  await expect(page.getByRole('button', { name: '기록 시작하기' })).toHaveCount(0)
  // 주소를 직접 열어도 기록지가 열리지 않는다
  await page.goto(`/games/${g.gameId}/record?side=black`)
  await expect(page.getByText('이 편의 기록자가 아닙니다')).toBeVisible()
})

test('세로 화면에서는 회전 안내가 나온다', async ({ context }) => {
  const page = await context.newPage()
  await ready(page)
  const g = await todayGame(page, 3)
  await signIn(page, g.recorders[0]!)
  await startRecording(page, g.gameId, '블랙')
  // 기록 시작 때 전체화면을 요청하므로 먼저 해제한다
  await page.evaluate(() => document.fullscreenElement && document.exitFullscreen())
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByText('가로로 돌려주세요')).toBeVisible()
})
