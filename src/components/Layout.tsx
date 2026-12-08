import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useAuth } from '@/app/AuthContext'
import { useBackend } from '@/app/BackendContext'
import { useCurrentSeason, useSeasonBundle, useMyRoles } from '@/application/queries'
import { getEnv } from '@/config/env'
import { cx } from './ui'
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

  return (
    <div className="flex min-h-dvh flex-col">
      <Header onMenu={() => setOpen(true)} />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 sm:px-6">
        <Outlet />
      </main>
      <Footer />
      <MenuDrawer open={open} onClose={() => setOpen(false)} />
      <InstallPrompt />
      <UpdatePrompt />
    </div>
  )
}

function Header({ onMenu }: { onMenu: () => void }) {
  const backend = useBackend()
  return (
    <header className="safe-top sticky top-0 z-30 bg-brand-700 text-white shadow">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2 font-black tracking-tight" aria-label="홈으로">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-accent-200 text-sm text-brand-800">
            M
          </span>
          <span className="text-lg">{getEnv().appName}</span>
        </Link>
        <div className="flex items-center gap-2">
          {backend.mode === 'local' && (
            <span
              className="rounded-full bg-accent-200 px-2 py-0.5 text-xs font-bold text-brand-900"
              title="브라우저 안 예시 데이터로 실행 중"
            >
              로컬 모드
            </span>
          )}
          <button
            type="button"
            onClick={onMenu}
            aria-label="전체 메뉴 열기"
            className="grid h-11 w-11 place-items-center rounded-xl hover:bg-brand-800"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>
    </header>
  )
}

function Footer() {
  return (
    <footer className="safe-bottom border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-6xl px-4 py-4 text-xs text-slate-500 sm:px-6">
        Mad.B 농구 리그 기록 관리 시스템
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
    { to: '/schedule', label: '전체 일정' },
    { to: '/standings', label: '팀 순위·개인 기록' },
  ]
  const captain: MenuItem[] = roles.captainTeams.length ? [{ to: '/submit', label: '제출서 작성' }] : []
  const admin: MenuItem[] = isAdmin
    ? [
        { to: '/admin', label: '관리자 홈' },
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
        className={cx(
          'safe-top absolute right-0 top-0 flex h-full w-[86%] max-w-sm flex-col overflow-y-auto bg-white shadow-xl transition-transform',
          open ? 'translate-x-0' : 'translate-x-full',
        )}
      >
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <p className="font-bold">{userId ? (profile?.display_name ?? '로그인됨') : '방문자'}</p>
            <p className="text-xs text-slate-500">
              {[
                isAdmin && '관리자',
                roles.captainTeams.length > 0 && `${roles.captainTeams.map((t) => t.name).join('·')}팀 주장`,
                roles.recorderGameIds.length > 0 && '오늘 기록 담당',
              ]
                .filter(Boolean)
                .join(' · ') || (userId ? '선수' : '로그인하면 역할별 메뉴가 보입니다')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="메뉴 닫기"
            className="grid h-11 w-11 place-items-center rounded-xl hover:bg-slate-100"
          >
            ✕
          </button>
        </div>
        <MenuSection items={common} />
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
            <NavLink
              to="/login"
              className="block rounded-xl bg-brand-700 px-4 py-3 text-center font-semibold text-white"
            >
              로그인
            </NavLink>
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
    <div className="border-b px-2 py-2">
      {title && <p className="px-2 pb-1 pt-2 text-xs font-bold text-slate-400">{title}</p>}
      <ul>
        {items.map((it) => (
          <li key={it.to + it.label}>
            <NavLink
              to={it.to}
              end={it.to === '/' || it.to === '/admin'}
              className={({ isActive }) =>
                cx(
                  'flex min-h-11 items-center rounded-lg px-3 text-[15px]',
                  isActive ? 'bg-brand-50 font-bold text-brand-800' : 'hover:bg-slate-100',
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
