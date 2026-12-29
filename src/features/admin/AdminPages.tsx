import { useMemo, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useBackend } from '@/app/BackendContext'
import { ADMIN_PASSWORD_MIN_LENGTH } from '@/application/adminLogin'
import { useAuth } from '@/app/AuthContext'
import { useCurrentSeason, usePlayers, useProfiles, useRpc, useSeasons } from '@/application/queries'
import type { Player } from '@/application/types'
import { errorMessage } from '@/infrastructure/errors'
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Forbidden,
  InlineAlert,
  LoadingBlock,
  PageTitle,
  SelectField,
  TextField,
} from '@/components/ui'
import { usePageHeader } from '@/components/pageHeader'
import { StepNav } from './StepNav'
import { CREATE_STEPS } from './steps'

export function AdminGuard({ children }: { children: ReactNode }) {
  const { isAdmin, loading, userId } = useAuth()
  if (loading) return <LoadingBlock />
  if (!userId) return <Forbidden message="관리자로 로그인하세요." />
  if (!isAdmin) return <Forbidden message="관리자만 사용할 수 있습니다." />
  return <>{children}</>
}

export function AdminHomePage() {
  const season = useCurrentSeason()
  const process = useRpc<{ p_date?: string | null }, number>('admin_process_forfeits')
  return (
    <AdminGuard>
      <PageTitle sub="리그 운영 메뉴">관리자</PageTitle>
      <div className="grid gap-3 sm:grid-cols-2">
        <AdminLink
          to="/admin/settings"
          title="리그 설정"
          body="현재 리그의 일정·대진, 마감 후 수정 권한, 몰수, 플레이오프, 팀·주장, 몰수 처리 값"
        />
        <AdminLink to="/admin/seasons" title="시즌 관리" body="새 리그 만들기, 지난 리그 보기" />
        <AdminLink
          to="/admin/players"
          title="선수단 관리"
          body="선수 일괄 추가(쉼표 구분), 이름·등번호 수정"
        />
        <AdminLink to="/admin/accounts" title="계정·권한" body="로그인 계정과 선수 연결, 관리자 지정" />
        <AdminLink to="/submit" title="제출서 대리 작성" body="관리자는 언제든 팀 제출서를 대신 작성·수정" />
      </div>
      <Card title="미제출 몰수 처리" className="mt-4">
        <p className="mb-2 text-sm text-slate-600">
          경기 당일 00:05에 예약 작업이 자동 실행됩니다. 예약 작업이 동작하지 않았을 때만 수동으로 실행하세요.
          {season.data && ` (현재 시즌: ${season.data.name})`}
        </p>
        <Button
          variant="secondary"
          loading={process.isPending}
          onClick={() => process.mutate({ p_date: null })}
        >
          오늘 일정 미제출 팀 몰수 처리
        </Button>
        {process.data !== undefined && (
          <p className="mt-2 text-sm text-brand-700">{process.data}경기를 몰수 처리했습니다.</p>
        )}
        {process.error && <InlineAlert>{errorMessage(process.error)}</InlineAlert>}
      </Card>
      <AdminPasswordCard />
    </AdminGuard>
  )
}

/** 관리자 비밀번호 로그인(D-037)의 비밀번호 설정·변경 */
function AdminPasswordCard() {
  const backend = useBackend()
  const status = useQuery({
    queryKey: ['admin-login-password-status'],
    queryFn: () => backend.rpc<{ is_set: boolean; updated_at: string | null }>('admin_login_password_status'),
  })
  const save = useRpc<{ p_password: string }>('admin_set_login_password')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const tooShort = pw.length > 0 && pw.length < ADMIN_PASSWORD_MIN_LENGTH
  const mismatch = pw2.length > 0 && pw !== pw2
  const isSet = status.data?.is_set
  return (
    <Card title="관리자 비밀번호 로그인" className="mt-4">
      <p className="mb-2 text-sm text-slate-600">
        로그인 화면의 &lsquo;관리자 비밀번호로 로그인&rsquo;에서 쓰는 비밀번호입니다. 맞게 입력하면 공용
        관리자 계정(관리자(비밀번호))으로 로그인됩니다. 운영자끼리만 공유하고, 바꾸면 틀린 시도로 걸린 잠금도
        풀립니다.
      </p>
      {status.isLoading ? (
        <LoadingBlock />
      ) : status.error ? (
        <InlineAlert>{errorMessage(status.error)}</InlineAlert>
      ) : (
        <p className="mb-3 text-sm">
          상태:{' '}
          {isSet ? <Badge tone="green">설정됨</Badge> : <Badge>설정 안 됨 — 비밀번호 로그인 불가</Badge>}
          {isSet && status.data?.updated_at && (
            <span className="ml-2 text-slate-500">
              마지막 변경{' '}
              {new Date(status.data.updated_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}
            </span>
          )}
        </p>
      )}
      <form
        className="flex flex-col gap-3 sm:max-w-sm"
        onSubmit={(e) => {
          e.preventDefault()
          if (tooShort || pw !== pw2 || !pw) return
          save.mutate(
            { p_password: pw },
            {
              onSuccess: () => {
                setPw('')
                setPw2('')
              },
            },
          )
        }}
      >
        <TextField
          label={isSet ? '새 비밀번호' : '비밀번호'}
          type="password"
          autoComplete="new-password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          hint={`${ADMIN_PASSWORD_MIN_LENGTH}자 이상 (짧은 숫자보다 8자 이상의 문구를 권장)`}
        />
        <TextField
          label="비밀번호 확인"
          type="password"
          autoComplete="new-password"
          value={pw2}
          onChange={(e) => setPw2(e.target.value)}
        />
        {tooShort && <InlineAlert tone="warn">{ADMIN_PASSWORD_MIN_LENGTH}자 이상이어야 합니다.</InlineAlert>}
        {mismatch && <InlineAlert tone="warn">두 비밀번호가 다릅니다.</InlineAlert>}
        {save.error && <InlineAlert>{errorMessage(save.error)}</InlineAlert>}
        {save.isSuccess && <InlineAlert tone="success">비밀번호를 저장했습니다.</InlineAlert>}
        <div>
          <Button type="submit" loading={save.isPending} disabled={!pw || tooShort || pw !== pw2}>
            {isSet ? '비밀번호 변경' : '비밀번호 설정'}
          </Button>
        </div>
      </form>
    </Card>
  )
}

function AdminLink({ to, title, body }: { to: string; title: string; body: string }) {
  return (
    <Link
      to={to}
      className="block rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:ring-brand-500"
    >
      <p className="font-bold">{title}</p>
      <p className="mt-1 text-sm text-slate-500">{body}</p>
    </Link>
  )
}

// ── 선수단 ─────────────────────────────────────────────────────
export function PlayersPage() {
  const players = usePlayers()
  const add = useRpc<{ p_names: string[] }, { added: string[]; duplicates: string[] }>('admin_add_players')
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Player | null>(null)
  const filtered = (players.data ?? []).filter((p) => p.name.includes(query.trim()))

  return (
    <AdminGuard>
      <PageTitle sub={`전체 ${players.data?.length ?? 0}명 · 리그와 상관없이 유지되는 선수단`}>
        선수단 관리
      </PageTitle>
      <Card title="선수 추가">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const names = text
              .split(/[,，\n]/)
              .map((s) => s.trim())
              .filter(Boolean)
            if (!names.length) return
            add.mutate({ p_names: names }, { onSuccess: (r) => r.duplicates.length === 0 && setText('') })
          }}
          className="flex flex-col gap-2"
        >
          <TextField
            label="이름 (쉼표로 구분해 여러 명)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="김OO, 이OO, 박OO"
            hint="같은 이름은 등록되지 않습니다. 동명이인은 이름 뒤에 구분 표시를 붙이세요. 예: 김OO(95), 김OO B"
          />
          <div>
            <Button type="submit" loading={add.isPending}>
              추가
            </Button>
          </div>
        </form>
        {add.data && (
          <div className="mt-3 flex flex-col gap-2">
            {add.data.added.length > 0 && (
              <InlineAlert tone="success">
                {add.data.added.length}명 추가: {add.data.added.join(', ')}
              </InlineAlert>
            )}
            {add.data.duplicates.length > 0 && (
              <InlineAlert tone="warn">
                이미 있는 이름이라 등록하지 않았습니다: <b>{add.data.duplicates.join(', ')}</b>. 동명이인이면
                구분 표시를 붙여 다시 입력하세요.
              </InlineAlert>
            )}
          </div>
        )}
        {add.error && <InlineAlert>{errorMessage(add.error)}</InlineAlert>}
      </Card>
      <Card title="선수 목록" className="mt-4">
        <TextField label="검색" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="이름" />
        {players.isLoading ? (
          <LoadingBlock />
        ) : players.error ? (
          <ErrorState error={players.error} />
        ) : filtered.length === 0 ? (
          <EmptyState title="선수가 없습니다" />
        ) : (
          <ul className="mt-3 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setEditing(p)}
                  className="flex min-h-11 w-full items-center justify-between rounded-xl bg-slate-50 px-3 text-left hover:bg-slate-100"
                >
                  <span className="font-semibold">{p.name}</span>
                  <span className="text-xs text-slate-500">
                    {p.jersey_number ? `#${p.jersey_number}` : ''} {p.position ?? ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {editing && <PlayerEditDialog player={editing} onClose={() => setEditing(null)} />}
    </AdminGuard>
  )
}

function PlayerEditDialog({ player, onClose }: { player: Player; onClose: () => void }) {
  const update = useRpc<{ p_player_id: string; p_name: string; p_jersey: string; p_position: string }>(
    'admin_update_player',
  )
  const [name, setName] = useState(player.name)
  const [jersey, setJersey] = useState(player.jersey_number ?? '')
  const [position, setPosition] = useState(player.position ?? '')
  return (
    <Dialog
      open
      title="선수 수정"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button
            loading={update.isPending}
            onClick={() =>
              update.mutate(
                { p_player_id: player.id, p_name: name, p_jersey: jersey, p_position: position },
                { onSuccess: onClose },
              )
            }
          >
            저장
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <TextField label="이름" value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label="등번호"
          value={jersey}
          onChange={(e) => setJersey(e.target.value)}
          inputMode="numeric"
        />
        <TextField label="포지션" value={position} onChange={(e) => setPosition(e.target.value)} />
        {update.error && <InlineAlert>{errorMessage(update.error)}</InlineAlert>}
      </div>
    </Dialog>
  )
}

// ── 계정 ───────────────────────────────────────────────────────
export function AccountsPage() {
  const { userId } = useAuth()
  const profiles = useProfiles()
  const players = usePlayers()
  const link = useRpc<{ p_profile_id: string; p_player_id: string | null }>('admin_link_profile')
  const setAdmin = useRpc<{ p_profile_id: string; p_is_admin: boolean }>('admin_set_admin')
  const [query, setQuery] = useState('')
  const linked = useMemo(
    () => new Set((profiles.data ?? []).map((p) => p.player_id).filter(Boolean)),
    [profiles.data],
  )
  const rows = (profiles.data ?? []).filter((p) => (p.display_name ?? '').includes(query.trim()))
  const err = link.error ?? setAdmin.error

  return (
    <AdminGuard>
      <PageTitle sub="카카오로 처음 로그인한 사용자는 여기서 선수와 연결해야 주장·기록자 권한을 쓸 수 있습니다.">
        계정·권한
      </PageTitle>
      {err && <InlineAlert>{errorMessage(err)}</InlineAlert>}
      <TextField
        label="검색"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="계정 이름"
      />
      {profiles.isLoading ? (
        <LoadingBlock />
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {rows.map((p) => (
            <li
              key={p.id}
              className="flex flex-col gap-2 rounded-2xl bg-white p-3 ring-1 ring-slate-200 sm:flex-row sm:items-center"
            >
              <div className="flex-1">
                <p className="font-semibold">
                  {p.display_name ?? '이름 없음'} {p.is_admin && <Badge tone="green">관리자</Badge>}{' '}
                  {p.id === userId && <Badge>나</Badge>}
                </p>
                {!p.player_id && <p className="text-xs text-red-700">선수 미연결</p>}
              </div>
              <div className="sm:w-56">
                <SelectField
                  label="연결된 선수"
                  value={p.player_id ?? ''}
                  onChange={(e) => link.mutate({ p_profile_id: p.id, p_player_id: e.target.value || null })}
                >
                  <option value="">연결 안 함</option>
                  {(players.data ?? [])
                    .filter((pl) => pl.id === p.player_id || !linked.has(pl.id))
                    .map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name}
                      </option>
                    ))}
                </SelectField>
              </div>
              <Button
                variant={p.is_admin ? 'secondary' : 'ghost'}
                size="sm"
                disabled={p.id === userId}
                onClick={() => setAdmin.mutate({ p_profile_id: p.id, p_is_admin: !p.is_admin })}
              >
                {p.is_admin ? '관리자 해제' : '관리자 지정'}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </AdminGuard>
  )
}

/** 메뉴의 "리그 설정": 현재 리그의 설정 화면으로 보낸다 (리그가 없으면 시즌 관리) */
export function LeagueSettingsPage() {
  const season = useCurrentSeason()
  return (
    <AdminGuard>
      {season.isLoading ? (
        <LoadingBlock />
      ) : season.error ? (
        <ErrorState error={season.error} />
      ) : season.data ? (
        <Navigate to={`/admin/seasons/${season.data.id}`} replace />
      ) : (
        <EmptyState
          title="리그가 없습니다"
          body="시즌 관리에서 새 리그를 만들면 여기서 설정할 수 있어요."
          action={
            <Link to="/admin/seasons/new" className="font-bold text-brand-700">
              새 리그 만들기
            </Link>
          }
        />
      )}
    </AdminGuard>
  )
}

// ── 시즌 목록·생성 1단계 ─────────────────────────────────────────
export function SeasonsPage() {
  const seasons = useSeasons()
  return (
    <AdminGuard>
      <PageTitle
        action={
          <Link
            to="/admin/seasons/new"
            className="rounded-xl bg-brand-700 px-4 py-2.5 font-semibold text-white"
          >
            새 리그 만들기
          </Link>
        }
      >
        시즌 관리
      </PageTitle>
      {seasons.isLoading ? (
        <LoadingBlock />
      ) : !seasons.data?.length ? (
        <EmptyState title="리그가 없습니다" body="새 리그 만들기로 시작하세요." />
      ) : (
        <ul className="flex flex-col gap-2">
          {seasons.data.map((s) => (
            <li key={s.id}>
              <Link
                to={`/admin/seasons/${s.id}`}
                className="flex min-h-14 items-center justify-between gap-2 rounded-2xl bg-white px-4 py-2.5 ring-1 ring-slate-200 hover:ring-brand-500"
              >
                {/* 좁은 화면: 이름 아래에 기간을 두어 낱말이 갈라지지 않게 한다 */}
                <span className="flex min-w-0 flex-col sm:flex-row sm:items-center sm:gap-3">
                  <span className="font-bold">{s.name}</span>
                  {s.start_date && (
                    <span className="whitespace-nowrap text-sm text-slate-500">
                      {s.start_date} ~ {s.end_date}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-2 text-sm text-slate-500">
                  <Badge tone={s.status === 'active' ? 'green' : s.status === 'setup' ? 'yellow' : 'slate'}>
                    {s.status === 'active' ? '진행 중' : s.status === 'setup' ? '준비 중' : '종료'}
                  </Badge>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </AdminGuard>
  )
}

const HALVES = ['상반기', '하반기'] as const
type Half = (typeof HALVES)[number]

/** 다음에 열릴 리그: 상반기 중이면 올해 하반기, 하반기 중이면 내년 상반기 */
function defaultSeason(): { year: number; half: Half } {
  const now = new Date()
  const half: Half = now.getMonth() < 6 ? '하반기' : '상반기'
  return { year: half === '상반기' ? now.getFullYear() + 1 : now.getFullYear(), half }
}

export function SeasonNewPage() {
  const players = usePlayers()
  const navigate = useNavigate()
  const create = useRpc<{ p_name: string; p_team_names: string[]; p_captain_ids: string[] }, string>(
    'admin_create_season',
  )
  usePageHeader({ kind: 'admin', title: '리그 생성' })
  const [{ year, half }, setSeason] = useState(defaultSeason)
  const name = `${year}년 ${half} 리그`
  const thisYear = new Date().getFullYear()
  const years = [...new Set([thisYear, thisYear + 1, thisYear + 2, year])].sort()
  const [teamNames, setTeamNames] = useState(['A팀', 'B팀', 'C팀', 'D팀'])
  const [captains, setCaptains] = useState<string[]>(['', '', '', ''])
  const ready =
    name.trim() && teamNames.every((t) => t.trim()) && captains.every(Boolean) && new Set(captains).size === 4

  return (
    <AdminGuard>
      <h1 className="sr-only">새 리그 만들기</h1>
      <StepNav steps={CREATE_STEPS} current="teams" />
      <Card title="1 · 리그 기본 정보">
        <div className="flex flex-col gap-4">
          <p className="-mt-1 text-[13px] text-slate-500">
            리그 이름은 연도와 상반기·하반기로 정해요. 주장 권한은 이 리그 기간에만 유효해요.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-[130px]">
              <SelectField
                label="연도"
                value={String(year)}
                onChange={(e) => setSeason((s) => ({ ...s, year: Number(e.target.value) }))}
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}년
                  </option>
                ))}
              </SelectField>
            </div>
            <div role="group" aria-label="시즌" className="flex gap-1.5">
              {HALVES.map((h) => (
                <button
                  key={h}
                  type="button"
                  aria-pressed={h === half}
                  onClick={() => setSeason((s) => ({ ...s, half: h }))}
                  className={
                    h === half
                      ? 'h-11 rounded-[10px] border border-brand-700 bg-brand-700 px-4 text-sm font-bold text-white'
                      : 'h-11 rounded-[10px] border border-slate-300 bg-white px-4 text-sm font-bold text-slate-900 hover:border-brand-500'
                  }
                >
                  {h}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-0.5 pl-2">
              <span className="text-xs text-slate-500">리그 이름</span>
              <span className="text-[22px] font-black leading-tight text-brand-900">{name}</span>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(240px,1fr))]">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="flex flex-col gap-2.5 rounded-[14px] border border-slate-200 bg-slate-50 p-3.5"
              >
                <span className="text-xs font-bold text-brand-700">팀 {i + 1}</span>
                <TextField
                  label="팀명"
                  value={teamNames[i]}
                  onChange={(e) => setTeamNames((t) => t.map((x, j) => (j === i ? e.target.value : x)))}
                />
                <SelectField
                  label="주장"
                  value={captains[i]}
                  onChange={(e) => setCaptains((c) => c.map((x, j) => (j === i ? e.target.value : x)))}
                >
                  <option value="">선택</option>
                  {(players.data ?? []).map((p) => (
                    <option
                      key={p.id}
                      value={p.id}
                      disabled={captains.includes(p.id) && captains[i] !== p.id}
                    >
                      {p.name}
                    </option>
                  ))}
                </SelectField>
              </div>
            ))}
          </div>
          {(players.data?.length ?? 0) < 4 && (
            <InlineAlert tone="warn">먼저 선수단 관리에서 선수를 등록하세요.</InlineAlert>
          )}
          {create.error && <InlineAlert>{errorMessage(create.error)}</InlineAlert>}
        </div>
      </Card>
      <div className="mt-4 flex items-center justify-between gap-3">
        <Button variant="secondary" disabled>
          이전
        </Button>
        <span className="text-center text-[13px] text-slate-500">연도·시즌과 팀별 주장을 정하세요</span>
        <Button
          disabled={!ready}
          loading={create.isPending}
          onClick={() =>
            create.mutate(
              { p_name: name, p_team_names: teamNames, p_captain_ids: captains },
              { onSuccess: (id) => navigate(`/admin/seasons/${id}?step=draft`) },
            )
          }
        >
          다음
        </Button>
      </div>
    </AdminGuard>
  )
}
