import { createBrowserRouter } from 'react-router'
import { Layout } from '@/components/Layout'
import { HomePage } from '@/features/home/HomePage'
import { SchedulePage } from '@/features/schedule/SchedulePage'
import { StandingsPage } from '@/features/standings/StandingsPage'
import { GameRoomPage } from '@/features/game/GameRoomPage'
import { ScoresheetPage } from '@/features/game/ScoresheetPage'
import { SubmissionListPage } from '@/features/submission/SubmissionListPage'
import { SubmissionEditPage } from '@/features/submission/SubmissionEditPage'
import {
  AccountsPage,
  AdminHomePage,
  PlayersPage,
  SeasonNewPage,
  SeasonsPage,
} from '@/features/admin/AdminPages'
import { SeasonManagePage } from '@/features/admin/SeasonManagePage'
import { AuthCallbackPage, DevToolsPage, LoginPage, MyPage } from '@/features/auth/AuthPages'
import { NotFound } from '@/components/NotFound'

export const routes = [
  // 기록지는 헤더 없는 전체화면
  { path: '/games/:gameId/record', element: <ScoresheetPage /> },
  {
    element: <Layout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/schedule', element: <SchedulePage /> },
      { path: '/standings', element: <StandingsPage /> },
      { path: '/games/:gameId', element: <GameRoomPage /> },
      { path: '/submit', element: <SubmissionListPage /> },
      { path: '/submit/:scheduleId', element: <SubmissionEditPage /> },
      { path: '/admin', element: <AdminHomePage /> },
      { path: '/admin/players', element: <PlayersPage /> },
      { path: '/admin/accounts', element: <AccountsPage /> },
      { path: '/admin/seasons', element: <SeasonsPage /> },
      { path: '/admin/seasons/new', element: <SeasonNewPage /> },
      { path: '/admin/seasons/:seasonId', element: <SeasonManagePage /> },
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
