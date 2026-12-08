/**
 * 기록 칸 누르기 판정 (정의서 4장 "입력 규칙").
 * - 짧게 탭(TAP_MAX_MS 미만에 뗌): +1
 * - 0.5초(LONG_PRESS_MS) 동안 누르고 있으면: −1 (게이지가 다 차는 순간 반영)
 * - 그 사이에 떼거나, 손가락이 칸 밖으로 나가거나, 시스템이 취소하면: 아무 입력 없음
 */
export const TAP_MAX_MS = 200
export const LONG_PRESS_MS = 500

export type PressOutcome = 'increment' | 'decrement' | 'cancel'

export interface PressTrackerOptions {
  onOutcome: (o: PressOutcome) => void
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (t: unknown) => void
}

export function createPressTracker(opts: PressTrackerOptions) {
  const now = opts.now ?? (() => performance.now())
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = opts.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>))
  let startedAt: number | null = null
  let timer: unknown = null
  let fired = false

  const reset = () => {
    if (timer !== null) clearTimer(timer)
    timer = null
    startedAt = null
  }

  return {
    down() {
      reset()
      fired = false
      startedAt = now()
      timer = setTimer(() => {
        timer = null
        fired = true
        startedAt = null
        opts.onOutcome('decrement')
      }, LONG_PRESS_MS)
    },
    up() {
      if (startedAt === null) {
        // 이미 길게 누르기가 반영됐거나 취소됨
        fired = false
        return
      }
      const held = now() - startedAt
      reset()
      opts.onOutcome(held < TAP_MAX_MS ? 'increment' : 'cancel')
    },
    cancel() {
      if (startedAt === null) return
      reset()
      opts.onOutcome('cancel')
    },
    get pressing() {
      return startedAt !== null
    },
    get fired() {
      return fired
    },
  }
}
