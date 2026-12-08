import { createPressTracker, LONG_PRESS_MS, type PressOutcome } from './pressGesture'

function setup() {
  let t = 0
  const timers: { at: number; fn: () => void }[] = []
  const outcomes: PressOutcome[] = []
  const tracker = createPressTracker({
    onOutcome: (o) => outcomes.push(o),
    now: () => t,
    setTimer: (fn, ms) => {
      const entry = { at: t + ms, fn }
      timers.push(entry)
      return entry
    },
    clearTimer: (h) => {
      const i = timers.indexOf(h as (typeof timers)[number])
      if (i >= 0) timers.splice(i, 1)
    },
  })
  const advance = (ms: number) => {
    t += ms
    for (const tm of [...timers]) {
      if (tm.at <= t) {
        timers.splice(timers.indexOf(tm), 1)
        tm.fn()
      }
    }
  }
  return { tracker, outcomes, advance }
}

describe('기록 칸 누르기', () => {
  it('짧은 탭은 +1', () => {
    const { tracker, outcomes, advance } = setup()
    tracker.down()
    advance(80)
    tracker.up()
    expect(outcomes).toEqual(['increment'])
  })

  it('0.5초 누르면 손을 떼기 전에 −1이 반영되고, 뗄 때 추가 입력은 없다', () => {
    const { tracker, outcomes, advance } = setup()
    tracker.down()
    advance(LONG_PRESS_MS)
    expect(outcomes).toEqual(['decrement'])
    advance(300)
    tracker.up()
    expect(outcomes).toEqual(['decrement'])
  })

  it('길게 누르는 중간에 떼면 아무 입력도 없다', () => {
    const { tracker, outcomes, advance } = setup()
    tracker.down()
    advance(350)
    tracker.up()
    advance(1000)
    expect(outcomes).toEqual(['cancel'])
  })

  it('손가락이 칸 밖으로 나가면 취소', () => {
    const { tracker, outcomes, advance } = setup()
    tracker.down()
    advance(100)
    tracker.cancel()
    advance(1000)
    tracker.up()
    expect(outcomes).toEqual(['cancel'])
  })

  it('연속 탭은 각각 +1', () => {
    const { tracker, outcomes, advance } = setup()
    for (let i = 0; i < 3; i++) {
      tracker.down()
      advance(50)
      tracker.up()
      advance(50)
    }
    expect(outcomes).toEqual(['increment', 'increment', 'increment'])
  })
})
