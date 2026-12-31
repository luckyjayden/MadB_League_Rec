import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useAuth } from '@/app/AuthContext'
import { useBackend } from '@/app/BackendContext'
import { useCurrentSeason, useSeasonBundle, useMyRoles } from '@/application/queries'
import { getEnv } from '@/config/env'
import { cx } from './ui'
import { PageHeaderContext, type PageHeader } from './pageHeader'
import { InstallPrompt } from './InstallPrompt'
import { UpdatePrompt } from './UpdatePrompt'

interface MenuItem {
  to: string
  label: string
}

export function Layout() {
  // 메뉴를 연 경로를 기억해 두고, 다른 화면으로 이동하면 자동으로 닫힌 상태가 된다
  const location = useLocation()
  const [openedAt, setOpenedAt] = useState<string | null>(null)
  const open = openedAt === location.pathname
  const setOpen = (v: boolean) => setOpenedAt(v ? location.pathname : null)
  const [pageHeader, setPageHeader] = useState<PageHeader | null>(null)

  return (
    <div className="flex min-h-dvh flex-col">
      <Header onMenu={() => setOpen(true)} page={pageHeader} />
      <main id="main" className={cx('mx-auto w-full flex-1 px-4 py-4 sm:px-6', WIDE)}>
        <PageHeaderContext.Provider value={setPageHeader}>
          <Outlet />
        </PageHeaderContext.Provider>
      </main>
      <Footer />
      <MenuDrawer open={open} onClose={() => setOpen(false)} />
      <InstallPrompt />
      <UpdatePrompt />
    </div>
  )
}

/** 디자인 기준: 1280px 화면에서 좌우 64px 여백(본문 1152px) */
const WIDE = 'max-w-[1200px]'

const TOP_NAV: MenuItem[] = [
  { to: '/', label: '홈' },
  { to: '/schedule', label: '전체 일정' },
  { to: '/standings', label: '순위' },
]

/** 로고 이미지(가로 600×165). onGreen: 초록 바탕에서 묻히지 않게 흰 테두리를 두른다 */
function Wordmark({ className, onGreen }: { className?: string; onGreen?: boolean }) {
  return (
    <img
      src="/logo.png"
      alt="Mad.B"
      width={600}
      height={165}
      draggable={false}
      className={cx(
        'w-auto shrink-0 select-none self-start object-contain',
        onGreen && 'logo-on-green',
        className,
      )}
    />
  )
}

function Header({ onMenu, page }: { onMenu: () => void; page: PageHeader | null }) {
  const backend = useBackend()
  const { userId } = useAuth()
  const season = useCurrentSeason()
  const back = page?.kind === 'back' ? page : null
  const admin = page?.kind === 'admin' ? page : null
  return (
    <header className="safe-top sticky top-0 z-30 bg-brand-700 text-white">
      {back && (
        <div className="flex min-h-14 items-center gap-1 px-3 py-1.5 lg:hidden">
          <Link
            to={back.backTo}
            aria-label={back.backLabel}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl hover:bg-brand-800"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M15 5l-7 7 7 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Link>
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-base font-bold">{back.title}</span>
            {back.sub && <span className="truncate text-xs text-[#D8EDE0]">{back.sub}</span>}
          </div>
        </div>
      )}
      <div
        className={cx(
          'mx-auto min-h-16 items-center gap-x-2.5 py-2.5 pl-4 pr-3 sm:gap-x-4 sm:px-6',
          WIDE,
          back ? 'hidden lg:flex' : 'flex',
        )}
      >
        <Link to="/" className="flex shrink-0 items-center" aria-label={`${getEnv().appName} 홈으로`}>
          <Wordmark onGreen className="h-[30px] lg:h-[34px]" />
        </Link>
        {admin && (
          <>
            <span className="shrink-0 rounded-full bg-accent-200 px-2.5 py-0.5 text-xs font-bold text-accent-900">
              관리자
            </span>
            <span className="min-w-0 truncate text-lg font-bold">{admin.title}</span>
          </>
        )}
        {!admin && season.data && (
          <span className="min-w-0 truncate rounded-full bg-accent-200 px-2.5 py-1 text-xs font-bold text-accent-900 lg:text-[13px]">
            {season.data.name}
          </span>
        )}
        {backend.mode === 'local' && (
          <span
            className="hidden shrink-0 rounded-full border border-white/50 sm:inline-block px-2 py-0.5 text-[11px] font-bold text-white"
            title="브라우저 안 예시 데이터로 실행 중"
          >
            로컬 모드
          </span>
        )}
        <nav aria-label="주요 메뉴" className="ml-auto hidden items-center gap-1 lg:flex">
          {(admin ? [{ to: '/', label: '홈으로' }] : TOP_NAV).map((it) => (
            <NavLink
              key={it.to}
              to={it.to}
              end={it.to === '/'}
              className={({ isActive }) =>
                cx(
                  'rounded-lg px-3 py-2.5 text-[15px] hover:bg-brand-800',
                  isActive || admin ? 'font-bold text-white' : 'font-medium text-[#D8EDE0]',
                )
              }
            >
              {it.label}
            </NavLink>
          ))}
        </nav>
        {!userId && (
          <Link
            to="/login"
            className="hidden rounded-[10px] bg-white px-4 py-2.5 text-sm font-bold text-brand-700 lg:block"
          >
            로그인
          </Link>
        )}
        <button
          type="button"
          onClick={onMenu}
          aria-label="전체 메뉴 열기"
          className="ml-auto grid h-11 w-11 shrink-0 place-items-center rounded-xl hover:bg-brand-800 lg:ml-0"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </header>
  )
}

function Footer() {
  return (
    <footer className="safe-bottom border-t border-slate-200">
      <div
        className={cx(
          'mx-auto flex flex-col gap-1 px-4 pb-7 pt-5 sm:px-6 lg:flex-row lg:items-baseline lg:gap-3',
          WIDE,
        )}
      >
        <Wordmark className="h-6 lg:h-7" />
        <span className="text-xs text-slate-500">Mad.B 농구 리그 기록 관리 시스템</span>
      </div>
    </footer>
  )
}

function MenuDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { userId, profile, isAdmin, signOut } = useAuth()
  const season = useCurrentSeason()
  const bundle = useSeasonBundle(season.data?.id)
  const roles = useMyRoles(bundle.data)
  const backend = useBackend()

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const common: MenuItem[] = [
    { to: '/', label: '홈' },
    { to: '/schedule', label: '전체 일정 보기' },
    { to: '/standings', label: '팀·개인 순위' },
  ]
  const captain: MenuItem[] = roles.captainTeams.length ? [{ to: '/submit', label: '제출서 작성' }] : []
  const admin: MenuItem[] = isAdmin
    ? [
        { to: '/admin', label: '관리자 홈' },
        { to: '/admin/settings', label: '리그 설정' },
        { to: '/admin/seasons', label: '시즌 관리' },
        { to: '/admin/players', label: '선수단 관리' },
        { to: '/admin/accounts', label: '계정·권한' },
        { to: '/submit', label: '제출서 (대리 제출)' },
      ]
    : []

  return (
    <div
      className={cx('fixed inset-0 z-40', open ? 'pointer-events-auto' : 'pointer-events-none')}
      aria-hidden={!open}
    >
      <div
        className={cx('absolute inset-0 bg-black/40 transition-opacity', open ? 'opacity-100' : 'opacity-0')}
        onClick={onClose}
      />
      <nav
        aria-label="전체 메뉴"
        // 메뉴 안의 링크를 누르면 바로 닫는다. 닫지 않으면 뒤로 가기로 돌아왔을 때 메뉴가 다시 펼쳐진다
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a')) onClose()
        }}
        className={cx(
          'safe-top absolute right-0 top-0 flex h-full w-[86%] max-w-sm flex-col overflow-y-auto bg-white shadow-xl transition-transform',
          open ? 'translate-x-0' : 'translate-x-full',
        )}
      >
        <div className="flex items-center justify-between px-5 pt-3">
          <Wordmark className="h-7" />
          <button
            type="button"
            onClick={onClose}
            aria-label="메뉴 닫기"
            className="grid h-11 w-11 place-items-center rounded-xl hover:bg-slate-100"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {!userId && (
          <div className="px-5 pb-1 pt-2">
            <NavLink
              to="/login"
              className="block rounded-xl bg-brand-700 px-4 py-3 text-center font-bold text-white"
            >
              로그인
            </NavLink>
          </div>
        )}
        <div className={cx('border-b border-slate-200 px-5 pb-3', !userId && 'hidden')}>
          <div>
            <p className="font-bold">{userId ? (profile?.display_name ?? '로그인됨') : '방문자'}</p>
            <p className="text-xs text-slate-500">
              {[
                isAdmin && '관리자',
                roles.captainTeams.length > 0 && `${roles.captainTeams.map((t) => t.name).join('·')} 주장`,
                roles.recorderGameIds.length > 0 && '오늘 기록 담당',
              ]
                .filter(Boolean)
                .join(' · ') || (userId ? '선수' : '로그인하면 역할별 메뉴가 보입니다')}
            </p>
          </div>
        </div>
        <MenuSection title="메뉴" items={common} />
        {captain.length > 0 && <MenuSection title="주장" items={captain} />}
        {admin.length > 0 && <MenuSection title="관리자" items={admin} />}
        <div className="mt-auto border-t px-4 py-3">
          {userId ? (
            <div className="flex flex-col gap-2">
              <NavLink to="/me" className="rounded-lg px-2 py-2 text-sm hover:bg-slate-100">
                내 정보
              </NavLink>
              <button
                type="button"
                onClick={() => void signOut()}
                className="rounded-lg px-2 py-2 text-left text-sm text-red-700 hover:bg-red-50"
              >
                로그아웃
              </button>
            </div>
          ) : (
            <p className="px-2 text-xs text-slate-500">로그인하면 역할별 메뉴가 보입니다</p>
          )}
          {backend.mode === 'local' && (
            <NavLink
              to="/dev"
              className="mt-2 block rounded-lg px-2 py-2 text-xs text-slate-500 hover:bg-slate-100"
            >
              로컬 모드 도구 (사용자 전환·네트워크 끊김·데이터 초기화)
            </NavLink>
          )}
        </div>
      </nav>
    </div>
  )
}

function MenuSection({ title, items }: { title?: string; items: MenuItem[] }) {
  return (
    <div className="px-2 pt-2">
      {title && <p className="px-3 pb-1 pt-2 text-xs text-slate-500">{title}</p>}
      <ul>
        {items.map((it) => (
          <li key={it.to + it.label}>
            <NavLink
              to={it.to}
              end={it.to === '/' || it.to === '/admin'}
              className={({ isActive }) =>
                cx(
                  'flex min-h-11 items-center rounded-lg px-3 text-[15px] font-medium',
                  isActive ? 'bg-brand-50 font-bold text-brand-900' : 'text-slate-900 hover:bg-slate-100',
                )
              }
            >
              {it.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  )
}
