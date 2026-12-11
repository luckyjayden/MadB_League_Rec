import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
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
import { StepNav } from './StepNav'
import { SEASON_STEPS } from './steps'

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
          to="/admin/seasons"
          title="시즌 관리"
          body="리그 생성, 드래프트, 일정·대진, 마감 후 수정 권한, 몰수, 플레이오프, 설정"
        />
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
    </AdminGuard>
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
                className="flex min-h-14 items-center justify-between rounded-2xl bg-white px-4 ring-1 ring-slate-200 hover:ring-brand-500"
              >
                <span className="font-bold">{s.name}</span>
                <span className="flex items-center gap-2 text-sm text-slate-500">
                  {s.start_date && `${s.start_date} ~ ${s.end_date}`}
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

function defaultSeasonName() {
  const now = new Date()
  const half = now.getMonth() < 6 ? '하반기' : '상반기'
  const year = half === '상반기' ? now.getFullYear() + 1 : now.getFullYear()
  return `${year}년 ${half} 리그`
}

export function SeasonNewPage() {
  const players = usePlayers()
  const navigate = useNavigate()
  const create = useRpc<{ p_name: string; p_team_names: string[]; p_captain_ids: string[] }, string>(
    'admin_create_season',
  )
  const [name, setName] = useState(defaultSeasonName)
  const [teamNames, setTeamNames] = useState(['A', 'B', 'C', 'D'])
  const [captains, setCaptains] = useState<string[]>(['', '', '', ''])
  const ready =
    name.trim() && teamNames.every((t) => t.trim()) && captains.every(Boolean) && new Set(captains).size === 4

  return (
    <AdminGuard>
      <PageTitle sub="리그 기본 정보 → 팀 드래프트 → 리그 일정">새 리그 만들기</PageTitle>
      <StepNav steps={SEASON_STEPS} current="teams" />
      <Card title="1단계 · 리그 이름, 팀명, 주장 4명">
        <div className="flex flex-col gap-4">
          <p className="-mt-1 text-[13px] text-slate-500">
            리그 이름은 연도와 상반기·하반기로 정해요. 주장 권한은 이 리그 기간에만 유효해요.
          </p>
          <TextField
            label="리그 이름"
            value={name}
            onChange={(e) => setName(e.target.value)}
            hint="예: 2027년 상반기 리그"
          />
          <div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(240px,1fr))]">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="flex flex-col gap-2.5 rounded-[14px] border border-slate-200 bg-slate-50 p-3.5"
              >
                <span className="text-xs font-bold text-brand-700">팀 {i + 1}</span>
                <TextField
                  label={`팀 ${'ABCD'[i]} 이름`}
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
          <div>
            <Button
              disabled={!ready}
              loading={create.isPending}
              onClick={() =>
                create.mutate(
                  { p_name: name, p_team_names: teamNames, p_captain_ids: captains },
                  { onSuccess: (id) => navigate(`/admin/seasons/${id}?tab=draft`) },
                )
              }
            >
              다음: 드래프트
            </Button>
          </div>
        </div>
      </Card>
    </AdminGuard>
  )
}
