/** 토요일만 고를 수 있는 달력. 고른 순서와 무관하게 날짜순으로 일정 번호가 붙는다. */
import { useState } from 'react'
import { cx } from '@/components/ui'

const WEEK = ['일', '월', '화', '수', '목', '금', '토']

function iso(y: number, m: number, d: number) {
  return new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10)
}

export function SaturdayCalendar({
  selected,
  max,
  onChange,
  initialMonth,
}: {
  selected: string[]
  max: number
  onChange: (dates: string[]) => void
  initialMonth?: string
}) {
  const start = initialMonth ? new Date(initialMonth + 'T00:00:00Z') : new Date()
  const [cursor, setCursor] = useState({ y: start.getUTCFullYear(), m: start.getUTCMonth() })
  const first = new Date(Date.UTC(cursor.y, cursor.m, 1))
  const days = new Date(Date.UTC(cursor.y, cursor.m + 1, 0)).getUTCDate()
  const blanks = first.getUTCDay()
  const sorted = [...selected].sort()
  const move = (delta: number) =>
    setCursor((c) => ({ y: c.y + Math.floor((c.m + delta) / 12), m: (((c.m + delta) % 12) + 12) % 12 }))

  return (
    <div className="max-w-[400px]">
      <div className="mb-2.5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => move(-1)}
          className="h-11 w-11 rounded-[10px] border border-slate-300 bg-white text-lg hover:bg-slate-50"
          aria-label="이전 달"
        >
          ‹
        </button>
        <span className="font-black">
          {cursor.y}년 {cursor.m + 1}월
        </span>
        <button
          type="button"
          onClick={() => move(1)}
          className="h-11 w-11 rounded-[10px] border border-slate-300 bg-white text-lg hover:bg-slate-50"
          aria-label="다음 달"
        >
          ›
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {WEEK.map((w) => (
          <span key={w} className={cx('py-1 font-bold', w === '토' ? 'text-brand-700' : 'text-slate-400')}>
            {w}
          </span>
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const d = i + 1
          const date = iso(cursor.y, cursor.m, d)
          const sat = (blanks + i) % 7 === 6
          const idx = sorted.indexOf(date)
          const on = idx >= 0
          return (
            <button
              key={date}
              type="button"
              disabled={!sat || (!on && selected.length >= max)}
              aria-pressed={on}
              aria-label={`${cursor.m + 1}월 ${d}일${on ? `, ${idx + 1}번째 일정` : ''}`}
              onClick={() => onChange(on ? selected.filter((x) => x !== date) : [...selected, date])}
              className={cx(
                'relative h-11 rounded-lg text-sm',
                !sat && 'text-slate-400',
                sat &&
                  !on &&
                  'border border-brand-200 bg-white font-bold text-brand-900 hover:bg-brand-50 disabled:border-transparent disabled:bg-transparent disabled:font-normal disabled:text-slate-400',
                on && 'bg-brand-700 font-black text-white',
              )}
            >
              {d}
              {on && <span className="absolute right-0.5 top-0.5 text-[9px]">{idx + 1}</span>}
            </button>
          )
        })}
      </div>
      <p className="mt-2 text-sm text-slate-600">
        <b>{selected.length}</b> / {max}회 선택{' '}
        {selected.length === max && '· 마지막 날짜가 플레이오프입니다'}
      </p>
    </div>
  )
}
