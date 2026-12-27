import type { Game, GameStatus, Side, Team } from '@/application/types'
import { Badge, cx } from './ui'

export function sideLabel(side: Side) {
  return side === 'black' ? '블랙' : '화이트'
}

export function teamName(teams: Map<string, Team>, id: string | null | undefined, fallback = '미정') {
  return (id && teams.get(id)?.name) || fallback
}

/** 화면에 보이는 팀 이름: "B" → "B팀" (이미 "팀"으로 끝나면 그대로) */
export function withTeamSuffix(name: string) {
  return name.endsWith('팀') ? name : `${name}팀`
}

export function teamLabel(teams: Map<string, Team>, id: string | null | undefined, fallback = '미정') {
  const name = id && teams.get(id)?.name
  return name ? withTeamSuffix(name) : fallback
}

export function gameKindLabel(game: Pick<Game, 'kind' | 'game_no'>) {
  if (game.kind === 'semifinal') return `4강 ${game.game_no}경기`
  if (game.kind === 'final') return '결승'
  return `${game.game_no}경기`
}

export function SideChip({ side, className }: { side: Side; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1',
        side === 'black'
          ? 'bg-team-black text-white ring-brand-300'
          : 'bg-team-white text-team-black ring-slate-300',
        className,
      )}
    >
      {sideLabel(side)}
    </span>
  )
}

const STATUS: Record<GameStatus, { label: string; tone: 'slate' | 'live' | 'green' | 'yellow' }> = {
  scheduled: { label: '예정', tone: 'slate' },
  live: { label: 'LIVE', tone: 'live' },
  finalized: { label: '확정', tone: 'green' },
  forfeit: { label: '몰수', tone: 'yellow' },
}

export function GameStatusBadge({ status }: { status: GameStatus }) {
  const s = STATUS[status]
  return <Badge tone={s.tone}>{s.label}</Badge>
}

export function DoubleBadge() {
  return (
    <Badge tone="yellow" className="font-black">
      승점 2배
    </Badge>
  )
}
