import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/app/AuthContext'
import { useBackend } from '@/app/BackendContext'
import { usePlayers, useRpc } from '@/application/queries'
import { errorMessage } from '@/infrastructure/errors'
import { Badge, Button, Card, InlineAlert, LoadingBlock, PageTitle, TextField } from '@/components/ui'

export function LoginPage() {
  const backend = useBackend()
  const { userId } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (userId) navigate('/', { replace: true })
  }, [userId, navigate])

  if (backend.mode === 'local') return <DevLogin />
  return (
    <div className="mx-auto flex max-w-sm flex-col gap-4 py-10 text-center">
      <h1 className="text-2xl font-black">로그인</h1>
      <p className="text-sm text-slate-600">
        카카오 계정으로 로그인합니다. 처음 로그인하면 관리자가 선수와 연결해 줘야 주장·기록자 권한을 쓸 수
        있습니다.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setError(null)
          try {
            await backend.signInWithKakao()
          } catch (e) {
            setError(errorMessage(e))
            setBusy(false)
          }
        }}
        className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-[#FEE500] text-lg font-bold text-[#191919] disabled:opacity-60"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#191919"
            d="M12 3C6.48 3 2 6.58 2 11c0 2.83 1.88 5.32 4.71 6.73l-.98 3.6c-.09.33.29.6.58.41l4.3-2.85c.46.05.92.08 1.39.08 5.52 0 10-3.58 10-8S17.52 3 12 3z"
          />
        </svg>
        카카오로 시작하기
      </button>
      {error && <InlineAlert>{error}</InlineAlert>}
      <p className="text-xs text-slate-400">로그인하지 않아도 일정·순위·스코어보드는 볼 수 있습니다.</p>
      <AdminPasswordLogin />
    </div>
  )
}

/** 관리자 비밀번호 로그인 (D-037). 운영자 공용 관리자 계정으로 로그인한다 */
function AdminPasswordLogin() {
  const backend = useBackend()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mx-auto min-h-11 px-3 text-sm text-slate-500 underline underline-offset-2"
      >
        관리자 비밀번호로 로그인
      </button>
    )
  }
  return (
    <form
      className="flex flex-col gap-3 rounded-2xl bg-white p-4 text-left ring-1 ring-slate-200"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        setBusy(true)
        setError(null)
        try {
          await backend.signInWithAdminPassword(password)
          // 로그인되면 로그인 화면이 홈으로 이동한다
        } catch (err) {
          setError(errorMessage(err))
          setPassword('')
        } finally {
          setBusy(false)
        }
      }}
    >
      <TextField
        label="관리자 비밀번호"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoFocus
      />
      {error && <InlineAlert>{error}</InlineAlert>}
      <Button type="submit" loading={busy} disabled={!password}>
        관리자로 로그인
      </Button>
      <p className="text-xs text-slate-500">
        틀린 시도가 15분 안에 5번이면 잠시 잠깁니다. 비밀번호는 관리자 화면에서 바꿀 수 있습니다.
      </p>
    </form>
  )
}

function DevLogin() {
  const backend = useBackend()
  const users = useQuery({ queryKey: ['dev-users'], queryFn: () => backend.dev!.users() })
  const [q, setQ] = useState('')
  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle sub="로컬 모드에는 카카오 로그인 대신 개발용 사용자 선택이 있습니다. 운영 빌드에는 포함되지 않습니다.">
        개발용 로그인
      </PageTitle>
      <TextField label="이름 검색" value={q} onChange={(e) => setQ(e.target.value)} />
      {users.isLoading ? (
        <LoadingBlock />
      ) : (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {(users.data ?? [])
            .filter((u) => u.name.includes(q.trim()))
            .map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  onClick={() => void backend.dev!.signIn(u.id)}
                  className="flex min-h-12 w-full items-center justify-between rounded-xl bg-white px-3 text-left ring-1 ring-slate-200 hover:ring-brand-500"
                >
                  <span className="font-semibold">{u.name}</span>
                  {u.isAdmin && <Badge tone="green">관리자</Badge>}
                </button>
              </li>
            ))}
        </ul>
      )}
      <div className="mt-6 flex flex-col">
        <AdminPasswordLogin />
      </div>
    </div>
  )
}

export function AuthCallbackPage() {
  const { userId, loading } = useAuth()
  const navigate = useNavigate()
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (userId) navigate('/', { replace: true })
  }, [userId, navigate])
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 8000)
    return () => clearTimeout(t)
  }, [])
  const params = new URLSearchParams(window.location.search)
  const err = params.get('error_description') ?? params.get('error')
  if (err) {
    return (
      <div className="mx-auto max-w-sm py-10">
        <InlineAlert>로그인에 실패했습니다: {err}</InlineAlert>
        <Link to="/login" className="mt-4 block text-center text-brand-700">
          다시 시도
        </Link>
      </div>
    )
  }
  return (
    <div className="py-10">
      <LoadingBlock label={loading ? '로그인 확인 중…' : '로그인 처리 중…'} />
      {slow && (
        <p className="text-center text-sm text-slate-500">
          오래 걸리면{' '}
          <Link to="/login" className="text-brand-700">
            다시 로그인
          </Link>
          하세요.
        </p>
      )}
    </div>
  )
}

export function MyPage() {
  const { profile, userId, refresh } = useAuth()
  const players = usePlayers()
  const update = useRpc<{ p_display_name: string; p_phone: string }>('update_my_profile')
  const [name, setName] = useState(profile?.display_name ?? '')
  const [phone, setPhone] = useState(profile?.phone ?? '')
  if (!userId) return <InlineAlert tone="warn">로그인하세요.</InlineAlert>
  const player = players.data?.find((p) => p.id === profile?.player_id)
  return (
    <div className="mx-auto max-w-md">
      <PageTitle>내 정보</PageTitle>
      <Card>
        <p className="mb-3 text-sm">
          연결된 선수:{' '}
          {player ? (
            <b>{player.name}</b>
          ) : (
            <span className="text-red-700">아직 연결되지 않았습니다. 관리자에게 선수 연결을 요청하세요.</span>
          )}
          {profile?.is_admin && (
            <Badge tone="green" className="ml-2">
              관리자
            </Badge>
          )}
        </p>
        <div className="flex flex-col gap-3">
          <TextField label="표시 이름" value={name} onChange={(e) => setName(e.target.value)} />
          <TextField
            label="연락처 (선택, 관리자만 볼 수 있음)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="tel"
          />
          {update.error && <InlineAlert>{errorMessage(update.error)}</InlineAlert>}
          {update.isSuccess && <InlineAlert tone="success">저장했습니다.</InlineAlert>}
          <div>
            <Button
              loading={update.isPending}
              onClick={() =>
                update.mutate({ p_display_name: name, p_phone: phone }, { onSuccess: () => void refresh() })
              }
            >
              저장
            </Button>
          </div>
        </div>
      </Card>
    </div>
  )
}

export function DevToolsPage() {
  const backend = useBackend()
  const [offline, setOffline] = useState(() => backend.dev?.isSimulatedOffline() ?? false)
  const [busy, setBusy] = useState(false)
  if (!backend.dev) return <InlineAlert tone="warn">로컬 모드에서만 쓸 수 있습니다.</InlineAlert>
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <PageTitle sub="브라우저 안 예시 데이터로 실행 중입니다. 탭마다 다른 사용자로 로그인해 기록자 2명을 흉내 낼 수 있습니다.">
        로컬 모드 도구
      </PageTitle>
      <Card title="사용자 전환">
        <Link to="/login" className="text-brand-700" onClick={() => void backend.signOut()}>
          다른 사용자로 로그인 →
        </Link>
      </Card>
      <Card title="네트워크 끊김 흉내 (이 탭만)">
        <p className="mb-2 text-sm text-slate-600">
          켜면 이 탭의 서버 요청과 실시간 연결이 끊긴 것처럼 동작합니다. 기록지 오프라인 대기열을 시험할 때
          쓰세요.
        </p>
        <Button
          variant={offline ? 'danger' : 'secondary'}
          onClick={() => {
            backend.dev!.setSimulatedOffline(!offline)
            setOffline(!offline)
          }}
        >
          {offline ? '오프라인 상태 — 눌러서 다시 연결' : '오프라인으로 전환'}
        </Button>
      </Card>
      <Card title="예시 데이터 다시 만들기">
        <p className="mb-2 text-sm text-slate-600">
          오늘 날짜 기준으로 예시 시즌을 새로 만듭니다(오늘 일정 4경기 기록 대기). 로컬 데이터는 모두
          지워집니다.
        </p>
        <Button
          variant="danger"
          loading={busy}
          onClick={async () => {
            setBusy(true)
            await backend.dev!.resetData()
            await backend.signOut()
            setBusy(false)
          }}
        >
          초기화
        </Button>
      </Card>
    </div>
  )
}
