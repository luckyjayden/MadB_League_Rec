import { memo, useEffect, useRef, useState } from 'react'
import { createPressTracker, LONG_PRESS_MS } from './pressGesture'
import { cx } from '@/components/ui'

function vibrate(ms: number) {
  try {
    navigator.vibrate?.(ms)
  } catch {
    /* iOS Safari 등 미지원 기기는 시각 피드백만 */
  }
}

/**
 * 기록 칸: 탭 +1, 0.5초 길게 누르기 −1 (게이지), 중간에 떼면 취소.
 * 누를 때 색이 반전되고, 숫자가 바뀌면 튀는 애니메이션으로 확인시킨다.
 */
export const StatButton = memo(function StatButton({
  value,
  label,
  onChange,
  disabled,
}: {
  value: number
  /** 스크린리더용: "선수2 2점" */
  label: string
  onChange: (delta: 1 | -1) => void
  disabled?: boolean
}) {
  const [pressing, setPressing] = useState(false)
  const [flash, setFlash] = useState<'up' | 'down' | null>(null)
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  const trackerRef = useRef<ReturnType<typeof createPressTracker> | null>(null)
  if (!trackerRef.current) {
    trackerRef.current = createPressTracker({
      onOutcome: (o) => {
        setPressing(false)
        if (o === 'increment') {
          onChangeRef.current(1)
          vibrate(10)
          setFlash('up')
        } else if (o === 'decrement') {
          onChangeRef.current(-1)
          vibrate(40)
          setFlash('down')
        }
      },
    })
  }
  const tracker = trackerRef.current

  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(null), 160)
    return () => clearTimeout(t)
  }, [flash])

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={`${label} ${value}. 탭하면 1 증가, 길게 누르면 1 감소`}
      className={cx(
        'relative flex h-full min-h-11 w-full min-w-11 touch-none items-center justify-center overflow-hidden rounded-lg text-2xl font-black ring-1 transition-colors duration-75 outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
        pressing || flash === 'up'
          ? 'bg-brand-700 text-white ring-brand-800'
          : flash === 'down'
            ? 'bg-red-600 text-white ring-red-700'
            : value > 0
              ? 'bg-brand-50 text-slate-900 ring-brand-200'
              : 'bg-white text-slate-400 ring-slate-200',
        disabled && 'opacity-40',
      )}
      onPointerDown={(e) => {
        if (disabled || e.button > 0) return
        setPressing(true)
        tracker.down()
      }}
      onPointerUp={() => tracker.up()}
      onPointerCancel={() => {
        setPressing(false)
        tracker.cancel()
      }}
      onPointerLeave={() => {
        // 손가락이 칸 밖으로 미끄러지면 취소
        if (tracker.pressing) {
          setPressing(false)
          tracker.cancel()
        }
      }}
      onKeyDown={(e) => {
        // 키보드 접근성: Enter/Space = +1, Backspace/Delete = −1
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onChange(1)
          setFlash('up')
        } else if (e.key === 'Backspace' || e.key === 'Delete') {
          e.preventDefault()
          onChange(-1)
          setFlash('down')
        }
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {pressing && (
        <span
          aria-hidden="true"
          className="press-gauge absolute inset-0 bg-red-500/80"
          style={{ ['--press-ms' as string]: `${LONG_PRESS_MS}ms` }}
        />
      )}
      <span key={value} className={cx('tabular relative', flash && 'value-bump')}>
        {value}
      </span>
    </button>
  )
})
