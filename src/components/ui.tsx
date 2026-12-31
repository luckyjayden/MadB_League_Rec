import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}
export { cx }

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'accent'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 disabled:bg-slate-300',
  secondary: 'bg-white text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50 disabled:text-slate-400',
  danger: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-slate-300',
  ghost: 'text-slate-700 hover:bg-slate-100 disabled:text-slate-400',
  accent: 'bg-accent-200 text-accent-950 hover:bg-accent-400 disabled:bg-slate-200',
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  loading,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
}) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || loading}
      className={cx(
        'inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed',
        size === 'sm' && 'min-h-9 px-3 text-sm',
        size === 'md' && 'px-4 text-[15px]',
        size === 'lg' && 'min-h-14 px-6 text-lg',
        VARIANTS[variant],
        className,
      )}
    >
      {loading && <Spinner small />}
      {children}
    </button>
  )
}

export function Card({
  title,
  action,
  children,
  className,
}: {
  title?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={cx('rounded-2xl border border-slate-200 bg-white p-4 lg:rounded-[18px] lg:p-5', className)}
    >
      {(title || action) && (
        <header className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
          {title && <h2 className="text-[17px] font-black text-slate-900 lg:text-lg">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  )
}

export function Badge({
  children,
  tone = 'slate',
  className,
}: {
  children: ReactNode
  tone?: 'slate' | 'green' | 'red' | 'yellow' | 'blue' | 'dark' | 'live'
  className?: string
}) {
  const tones = {
    slate: 'bg-slate-100 text-slate-700',
    green: 'bg-brand-100 text-brand-800',
    red: 'bg-red-100 text-red-700',
    yellow: 'bg-accent-100 text-accent-900',
    blue: 'bg-sky-100 text-sky-800',
    dark: 'bg-team-black text-white',
    live: 'bg-brand-700 font-black text-white',
  }
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Spinner({ small }: { small?: boolean }) {
  return (
    <span
      role="status"
      aria-label="불러오는 중"
      className={cx(
        'inline-block animate-spin rounded-full border-2 border-current border-r-transparent',
        small ? 'h-4 w-4' : 'h-6 w-6',
      )}
    />
  )
}

export function LoadingBlock({ label = '불러오는 중…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-10 text-slate-500" aria-live="polite">
      <Spinner /> <span>{label}</span>
    </div>
  )
}

export function EmptyState({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white/60 px-4 py-8 text-center">
      <p className="font-semibold text-slate-700">{title}</p>
      {body && <p className="text-sm text-slate-500">{body}</p>}
      {action}
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : String(error)
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-3 rounded-2xl bg-red-50 px-4 py-6 text-center ring-1 ring-red-200"
    >
      <p className="font-semibold text-red-800">문제가 생겼습니다</p>
      <p className="text-sm text-red-700">{msg}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          다시 시도
        </Button>
      )}
    </div>
  )
}

export function Forbidden({ message = '이 화면을 볼 권한이 없습니다.' }: { message?: string }) {
  return (
    <div role="alert" className="rounded-2xl bg-accent-50 px-4 py-8 text-center ring-1 ring-accent-200">
      <p className="font-semibold text-slate-800">권한 없음</p>
      <p className="mt-1 text-sm text-slate-600">{message}</p>
    </div>
  )
}

export function FullScreenMessage({
  title,
  body,
  loading,
}: {
  title: string
  body?: string
  loading?: boolean
}) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-brand-700 px-6 text-center text-white">
      <img
        src="/logo.png"
        alt="Mad.B"
        width={600}
        height={165}
        className="logo-on-green h-12 w-auto shrink-0 object-contain"
      />
      {loading && <Spinner />}
      <p className="text-lg font-semibold">{title}</p>
      {body && <p className="max-w-sm text-sm text-brand-100">{body}</p>}
    </div>
  )
}

export function PageTitle({
  children,
  sub,
  action,
}: {
  children: ReactNode
  sub?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h1 className="text-xl font-black text-slate-900">{children}</h1>
        {sub && <p className="mt-0.5 text-sm text-slate-500">{sub}</p>}
      </div>
      {action}
    </div>
  )
}

export function Dialog({
  open,
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    ref.current?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-2 sm:items-center"
      onClick={onClose}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={cx(
          'max-h-[92dvh] w-full overflow-auto rounded-2xl bg-white p-4 shadow-xl outline-none',
          wide ? 'max-w-2xl' : 'max-w-md',
        )}
      >
        <h2 id={titleId} className="mb-3 text-lg font-bold">
          {title}
        </h2>
        {children}
        {footer && <div className="mt-4 flex flex-wrap justify-end gap-2">{footer}</div>}
      </div>
    </div>
  )
}

export function InlineAlert({
  tone = 'error',
  children,
}: {
  tone?: 'error' | 'info' | 'success' | 'warn'
  children: ReactNode
}) {
  const tones = {
    error: 'bg-red-50 text-red-800 ring-red-200',
    info: 'bg-sky-50 text-sky-800 ring-sky-200',
    success: 'bg-brand-50 text-brand-800 ring-brand-200',
    warn: 'bg-accent-100 text-accent-950 ring-accent-400/40',
  }
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx('rounded-xl px-3 py-2 text-sm ring-1', tones[tone])}
    >
      {children}
    </div>
  )
}

export function TextField({
  label,
  hint,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId()
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1 block text-sm font-semibold text-slate-700">{label}</span>
      <input
        id={id}
        {...rest}
        className={cx(
          'min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-[15px] outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-200',
          rest.className,
        )}
      />
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

export function SelectField({
  label,
  children,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string; children: ReactNode }) {
  const id = useId()
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1 block text-sm font-semibold text-slate-700">{label}</span>
      <select
        id={id}
        {...rest}
        className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-[15px] outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-200"
      >
        {children}
      </select>
    </label>
  )
}
