import { expect, test } from '@playwright/test'
import { ADMIN_ID, playerUser, ready, signIn, todayGame } from './helpers'

test('마감 후 주장은 수정할 수 없고, 관리자가 그 일정을 열면 제출할 수 있다', async ({ page }) => {
  await ready(page)
  const g = await todayGame(page, 1)
  // A팀 주장 = 예시 데이터 선수 0번
  await signIn(page, playerUser(0))
  await page.goto('/submit')
  await expect(page.getByRole('heading', { name: '제출서' })).toBeVisible()
  const teamId = await page.evaluate(async () => {
    const t = await window.__madb!.select('teams', { filters: [{ col: 'slot', op: 'eq', value: 'A' }] })
    return t[0]!.id as string
  })
  await page.goto(`/submit/${g.scheduleId}?team=${teamId}`)
  await expect(page.getByText('마감되었습니다')).toBeVisible()
  await expect(page.getByRole('button', { name: /제출/ }).last()).toBeDisabled()

  // 관리자가 일정 수정 권한을 연다
  await signIn(page, ADMIN_ID)
  await page.evaluate(
    (id) => window.__madb!.rpc('admin_set_schedule_unlock', { p_schedule_id: id, p_unlocked: true }),
    g.scheduleId,
  )

  await signIn(page, playerUser(0))
  await page.reload()
  await page.waitForFunction(() => !!window.__madb)
  await expect(page.getByText('마감 후 수정 허용')).toBeVisible()
  // 참석자 한 명 빼고 다시 제출
  const chips = page
    .locator('section')
    .filter({ hasText: '1 · 참석자' })
    .getByRole('button', { pressed: true })
  const before = await chips.count()
  await chips.last().click()
  await expect(chips).toHaveCount(before - 1)
  // 빠진 사람이 전광판 담당이었다면 제출 전 검사가 막고, 다른 사람을 고르면 풀린다
  if (await page.getByText('전광판 담당 1명을 고르세요').isVisible()) {
    await expect(page.getByRole('button', { name: '수정 제출' })).toBeDisabled()
    await page.getByLabel('전광판 1명').selectOption({ index: 1 })
  }
  await page.getByRole('button', { name: '수정 제출' }).click()
  await expect(page.getByText('제출했습니다.')).toBeVisible()
})

test('관리자는 마감과 관계없이 대리 제출할 수 있고, 엔트리 9명 이상이면 승점 2배 표시가 붙는다', async ({
  page,
}) => {
  await ready(page)
  const g = await todayGame(page, 1)
  await signIn(page, ADMIN_ID)
  const teamId = g.blackTeam
  await page.goto(`/submit/${g.scheduleId}?team=${teamId}`)
  await expect(page.getByText('관리자 대리 작성')).toBeVisible()
  // 참석자 전원 + 엔트리 전원
  const attendeeCard = page.locator('section').filter({ hasText: '1 · 참석자' })
  for (const chip of await attendeeCard.getByRole('button', { pressed: false }).all()) await chip.click()
  for (const add of await page.getByRole('button', { name: /^\+ / }).all()) await add.click()
  await expect(page.getByText('승점 2배').first()).toBeVisible()
  await page.getByRole('button', { name: '수정 제출' }).click()
  await expect(page.getByText('제출했습니다.')).toBeVisible()
})
