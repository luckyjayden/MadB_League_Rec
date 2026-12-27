import { cx } from '@/components/ui'

export interface Step {
  key: string
  label: string
}

/** 리그 생성 단계 표시 (디자인: 번호 원 + 이름의 알약 버튼, 현재 단계는 흰 바탕·초록 테두리) */
export function StepNav({
  steps,
  current,
  onSelect,
  label = '리그 생성 단계',
}: {
  steps: readonly Step[]
  current: string
  /** 없으면 현재 단계만 표시하고 이동할 수 없다 */
  onSelect?: (key: string) => void
  label?: string
}) {
  return (
    <ol aria-label={label} className="mb-5 flex flex-wrap gap-2">
      {steps.map((s, i) => {
        const on = s.key === current
        const done = i < steps.findIndex((x) => x.key === current)
        return (
          <li key={s.key}>
            <button
              type="button"
              aria-current={on ? 'step' : undefined}
              disabled={!onSelect}
              onClick={() => onSelect?.(s.key)}
              className={cx(
                'flex h-11 items-center gap-2 rounded-full border pl-1.5 pr-3.5 text-sm font-bold disabled:cursor-default',
                on
                  ? 'border-brand-700 bg-white text-brand-900'
                  : 'border-slate-200 bg-transparent enabled:hover:border-brand-500',
                !on && (done ? 'text-brand-900' : 'text-slate-500'),
              )}
            >
              <span
                className={cx(
                  'tabular grid h-[30px] w-[30px] place-items-center rounded-full text-[13px]',
                  on
                    ? 'bg-brand-700 text-white'
                    : done
                      ? 'bg-brand-50 text-brand-700'
                      : 'bg-[#EEF0EA] text-slate-500',
                )}
              >
                {i + 1}
              </span>
              {s.label}
            </button>
          </li>
        )
      })}
    </ol>
  )
}
