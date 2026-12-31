import { expect, test } from '@playwright/test'
import { ready } from './helpers'

test.describe('비로그인 방문자', () => {
  test('홈·일정·순위·경기 결과를 조회할 수 있고 쓰기 메뉴는 보이지 않는다', async ({ page }) => {
    await ready(page)
    await expect(page.getByRole('heading', { name: '2026년 하반기 리그 (예시)' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '오늘의 경기' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '1 · 팀 순위' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '2 · 개인 기록 순위' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '3 · 리그 일정' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '4 · 이번 주 MVP' })).toBeVisible()

    await page.getByRole('button', { name: '전체 메뉴 열기' }).click()
    const menu = page.getByRole('navigation', { name: '전체 메뉴' })
    await expect(menu.getByRole('link', { name: '전체 일정 보기' })).toBeVisible()
    await expect(menu.getByRole('link', { name: '로그인' })).toBeVisible()
    await expect(menu.getByText('제출서')).toHaveCount(0)
    await expect(menu.getByText('관리자 홈')).toHaveCount(0)
    await menu.getByRole('link', { name: '전체 일정 보기' }).click()

    await expect(page.getByRole('heading', { name: '전체 일정' })).toBeVisible()
    await expect(page.locator('main ol > li')).toHaveCount(10)

    // 뒤로 가기로 홈에 돌아왔을 때 메뉴가 다시 펼쳐져 있으면 안 된다
    await page.goBack()
    await expect(page.getByRole('heading', { name: '오늘의 경기' })).toBeVisible()
    await expect(page.locator('nav[aria-label="전체 메뉴"]').locator('..')).toHaveAttribute(
      'aria-hidden',
      'true',
    )
    await page.goForward()
    await expect(page.getByRole('heading', { name: '전체 일정' })).toBeVisible()
    await page.getByRole('link', { name: /확정/ }).first().click()
    await expect(page.getByRole('region', { name: '스코어보드' })).toBeVisible()
    await expect(page.getByRole('button', { name: '기록 시작하기' })).toHaveCount(0)

    await page.goto('/standings')
    await expect(page.locator('table').first().locator('tbody tr')).toHaveCount(4)
  })

  test('관리자·제출서 화면은 권한 없음으로 막힌다', async ({ page }) => {
    await ready(page, '/admin')
    await expect(page.getByText('권한 없음')).toBeVisible()
    await page.goto('/submit')
    await expect(page.getByText('권한 없음')).toBeVisible()
  })

  test('PWA manifest와 아이콘이 제공된다', async ({ page, request }) => {
    await ready(page)
    const manifest = await (await request.get('/manifest.webmanifest')).json().catch(() => null)
    // 개발 서버에서는 플러그인이 manifest를 빌드 때만 만든다 → 정적 아이콘만 확인
    if (manifest) expect(manifest.display).toBe('standalone')
    expect((await request.get('/icons/icon-192.png')).ok()).toBe(true)
    expect((await request.get('/icons/icon-512.png')).ok()).toBe(true)
  })
})
