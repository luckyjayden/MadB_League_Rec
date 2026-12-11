import { expect, type Page } from '@playwright/test'

export const ADMIN_ID = '00000000-0000-4000-8000-000000000001'
/** 예시 데이터의 선수 i(0부터) 계정 */
export const playerUser = (i: number) => `00000000-0000-4000-8000-${String(1000 + i).padStart(12, '0')}`

declare global {
  interface Window {
    __madb?: {
      rpc: (fn: string, args?: Record<string, unknown>) => Promise<unknown>
      select: (t: string, o?: unknown) => Promise<Record<string, unknown>[]>
      signOut: () => Promise<void>
      dev: { signIn: (id: string) => Promise<void>; setSimulatedOffline: (o: boolean) => void }
    }
  }
}

/** 로컬 DB 준비(처음에는 예시 데이터 생성)까지 기다린다 */
export async function ready(page: Page, path = '/') {
  await page.goto(path)
  await page.waitForFunction(() => !!window.__madb, null, { timeout: 90_000 })
}

export async function signIn(page: Page, userId: string) {
  await page.evaluate((id) => window.__madb!.dev.signIn(id), userId)
}

export interface TodayGame {
  gameId: string
  scheduleId: string
  recorders: string[]
  blackTeam: string
  whiteTeam: string
}

/** 오늘 일정의 n경기와 그 경기 기록지 담당 계정 */
export async function todayGame(page: Page, gameNo = 1): Promise<TodayGame> {
  return page.evaluate(
    async ({ gameNo, admin }) => {
      const b = window.__madb!
      await b.dev.signIn(admin)
      const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
      const sc = (
        await b.select('schedules', { filters: [{ col: 'game_date', op: 'eq', value: today }] })
      )[0]!
      const g = (
        await b.select('games', {
          filters: [
            { col: 'schedule_id', op: 'eq', value: sc.id },
            { col: 'game_no', op: 'eq', value: gameNo },
          ],
        })
      )[0]!
      const ra = await b.select('record_assignments', {
        filters: [
          { col: 'game_id', op: 'eq', value: g.id },
          { col: 'role', op: 'eq', value: 'scoresheet' },
        ],
      })
      const profiles = await b.select('profiles', {
        filters: [{ col: 'player_id', op: 'in', value: ra.map((r) => r.player_id) }],
      })
      return {
        gameId: g.id as string,
        scheduleId: sc.id as string,
        recorders: profiles.map((p) => p.id as string),
        blackTeam: g.black_team_id as string,
        whiteTeam: g.white_team_id as string,
      }
    },
    { gameNo, admin: ADMIN_ID },
  )
}

export async function scoreOf(page: Page) {
  const txt = await page.getByLabel(/^블랙 \d+ 대 화이트 \d+$/).getAttribute('aria-label')
  const m = txt!.match(/블랙 (\d+) 대 화이트 (\d+)/)!
  return { black: Number(m[1]), white: Number(m[2]) }
}

export async function expectScore(page: Page, black: number, white: number) {
  await expect(page.getByLabel(`블랙 ${black} 대 화이트 ${white}`)).toBeVisible()
}

/** 기록 칸 길게 누르기(마우스 포인터) */
export async function longPress(page: Page, name: RegExp, ms = 650) {
  const box = (await page.getByRole('button', { name }).first().boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(ms)
  await page.mouse.up()
}
