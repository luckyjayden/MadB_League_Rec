import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react'
import { createBrowserRouter } from 'react-router'
import { Layout } from '@/components/Layout'
import { LoadingBlock } from '@/components/ui'
import { NotFound } from '@/components/NotFound'
import { HomePage } from '@/features/home/HomePage'
import { SchedulePage } from '@/features/schedule/SchedulePage'
import { StandingsPage } from '@/features/standings/StandingsPage'
import { GameRoomPage } from '@/features/game/GameRoomPage'
import { AuthCallbackPage, DevToolsPage, LoginPage, MyPage } from '@/features/auth/AuthPages'

// 기록지·제출서·관리자 화면은 따로 불러온다(서비스 워커가 미리 캐시하므로 오프라인에서도 열린다)
function page(load: () => Promise<unknown>, name: string): LazyExoticComponent<ComponentType> {
  return lazy(async () => ({ default: ((await load()) as Record<string, ComponentType>)[name]! }))
}
const ScoresheetPage = page(() => import('@/features/game/ScoresheetPage'), 'ScoresheetPage')
const SubmissionListPage = page(
  () => import('@/features/submission/SubmissionListPage'),
  'SubmissionListPage',
)
const SubmissionEditPage = page(
  () => import('@/features/submission/SubmissionEditPage'),
  'SubmissionEditPage',
)
const AdminHomePage = page(() => import('@/features/admin/AdminPages'), 'AdminHomePage')
const PlayersPage = page(() => import('@/features/admin/AdminPages'), 'PlayersPage')
const AccountsPage = page(() => import('@/features/admin/AdminPages'), 'AccountsPage')
const SeasonsPage = page(() => import('@/features/admin/AdminPages'), 'SeasonsPage')
const SeasonNewPage = page(() => import('@/features/admin/AdminPages'), 'SeasonNewPage')
const SeasonManagePage = page(() => import('@/features/admin/SeasonManagePage'), 'SeasonManagePage')
const LeagueSettingsPage = page(() => import('@/features/admin/AdminPages'), 'LeagueSettingsPage')

function withSuspense(C: ComponentType) {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <C />
    </Suspense>
  )
}

export const routes = [
  // 기록지는 헤더 없는 전체화면
  { path: '/games/:gameId/record', element: withSuspense(ScoresheetPage) },
  {
    element: <Layout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/schedule', element: <SchedulePage /> },
      { path: '/standings', element: <StandingsPage /> },
      { path: '/games/:gameId', element: <GameRoomPage /> },
      { path: '/submit', element: withSuspense(SubmissionListPage) },
      { path: '/submit/:scheduleId', element: withSuspense(SubmissionEditPage) },
      { path: '/admin', element: withSuspense(AdminHomePage) },
      { path: '/admin/players', element: withSuspense(PlayersPage) },
      { path: '/admin/accounts', element: withSuspense(AccountsPage) },
      { path: '/admin/seasons', element: withSuspense(SeasonsPage) },
      { path: '/admin/seasons/new', element: withSuspense(SeasonNewPage) },
      { path: '/admin/seasons/:seasonId', element: withSuspense(SeasonManagePage) },
      { path: '/admin/settings', element: withSuspense(LeagueSettingsPage) },
      { path: '/login', element: <LoginPage /> },
      { path: '/auth/callback', element: <AuthCallbackPage /> },
      { path: '/me', element: <MyPage /> },
      { path: '/dev', element: <DevToolsPage /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]

export function createAppRouter() {
  return createBrowserRouter(routes)
}
