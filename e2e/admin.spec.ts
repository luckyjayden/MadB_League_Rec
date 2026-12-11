import { expect, test } from '@playwright/test'
import { ADMIN_ID, ready, signIn } from './helpers'

test('선수 일괄 추가는 동명이인을 거부하고 구분 표시를 안내한다', async ({ page }) => {
  await ready(page)
  await signIn(page, ADMIN_ID)
  await page.goto('/admin/players')
  await page.getByLabel('이름 (쉼표로 구분해 여러 명)').fill('신입일, 신입이, 김민준')
  await page.getByRole('button', { name: '추가' }).click()
  await expect(page.getByText('2명 추가: 신입일, 신입이')).toBeVisible()
  await expect(page.getByText(/이미 있는 이름이라 등록하지 않았습니다/)).toContainText('김민준')
})

test('리그 생성 3단계: 팀·주장 → 드래프트 → 토요일 10개 선택 시 템플릿대로 대진·담당 팀 자동 설정', async ({
  page,
}) => {
  await ready(page)
  await signIn(page, ADMIN_ID)
  await page.goto('/admin/seasons/new')
  await page.getByLabel('리그 이름').fill('2027년 상반기 리그')
  const names = ['청룡', '백호', '주작', '현무']
  for (let i = 0; i < 4; i++) {
    await page.getByLabel(`팀 ${'ABCD'[i]} 이름`).fill(names[i]!)
    await page
      .getByLabel('주장')
      .nth(i)
      .selectOption({ index: i + 1 })
  }
  await page.getByRole('button', { name: '다음: 드래프트' }).click()

  // 2단계: 이름 입력으로 한 명씩 추가
  await expect(page.getByRole('heading', { name: '2단계 · 팀 드래프트 기록' })).toBeVisible()
  const input = page.getByLabel('청룡팀에 선수 추가')
  const firstChip = await page.locator('span.cursor-grab').first().innerText()
  await input.fill(firstChip)
  await input.press('Enter')
  await expect(page.getByText('아직 뽑히지 않은 선수 35명')).toBeVisible()
  await page.getByRole('button', { name: '드래프트 저장' }).click()

  // 3단계: 2027년 3월부터 토요일 10개
  await expect(page.getByRole('heading', { name: '3단계 · 리그 일정' })).toBeVisible()
  while (!(await page.getByText('2027년 3월').isVisible()))
    await page.getByRole('button', { name: '다음 달' }).click()
  for (let picked = 0; picked < 10;) {
    // 선택 안 된 토요일만 "N월 D일" 이름을 가진다
    const free = page.getByRole('button', { name: /^\d+월 \d+일$/, disabled: false })
    if ((await free.count()) === 0) {
      await page.getByRole('button', { name: '다음 달' }).click()
      continue
    }
    await free.first().click()
    picked++
  }
  await expect(page.getByText('10/10개 선택')).toBeVisible()
  await expect(page.getByText('1경기 청룡 vs 백호 (기록 주작·심판 현무)').first()).toBeVisible()
  await page.getByRole('button', { name: '이 일정으로 만들기' }).click()

  // 일정·대진 탭: 정규 9회 + 플레이오프 1회, 1라운드 1일차 3경기 = C vs B (기록 D·심판 A)
  await expect(page.getByText('마감 후 수정 권한 열기')).toHaveCount(10)
  const first = page.locator('section').filter({ hasText: '1R 1일차' }).first()
  await expect(first.getByText('3경기').locator('..')).toContainText('주작 vs 백호')
  await expect(first.getByText('기록 현무 · 심판 청룡')).toBeVisible()
})

test('관리자 비밀번호: 관리자가 설정 → 로그아웃 → 틀리면 거부, 맞으면 공용 관리자 계정으로 로그인', async ({
  page,
}) => {
  await ready(page)
  await signIn(page, ADMIN_ID)
  await page.goto('/admin')
  const card = page.locator('section', { hasText: '관리자 비밀번호 로그인' })
  await expect(card.getByText('설정 안 됨')).toBeVisible()
  await card.getByLabel(/^비밀번호\s*4자 이상/).fill('mad-b-0005')
  await card.getByLabel('비밀번호 확인').fill('mad-b-0005')
  await card.getByRole('button', { name: '비밀번호 설정' }).click()
  await expect(card.getByText('비밀번호를 저장했습니다.')).toBeVisible()
  await expect(card.getByText('설정됨')).toBeVisible()

  await page.evaluate(() => window.__madb!.signOut())
  await page.goto('/login')
  await page.getByRole('button', { name: '관리자 비밀번호로 로그인' }).click()
  await page.getByLabel('관리자 비밀번호').fill('wrong-pw')
  await page.getByRole('button', { name: '관리자로 로그인' }).click()
  await expect(page.getByText('비밀번호가 맞지 않습니다.')).toBeVisible()

  await page.getByLabel('관리자 비밀번호').fill('mad-b-0005')
  await page.getByRole('button', { name: '관리자로 로그인' }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: '관리자', exact: true })).toBeVisible()
  await page.goto('/admin/accounts')
  await expect(
    page.locator('li', { hasText: '관리자(비밀번호)' }).getByText('나', { exact: true }),
  ).toBeVisible()
})
