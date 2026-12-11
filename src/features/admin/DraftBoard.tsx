/**
 * 팀 드래프트 기록 (정의서 3장 리그 생성 2단계).
 * 주장마다 세로 열, 열마다 입력칸. 한 줄을 채우면 다음 줄이 생긴다.
 * 아래 아직 뽑히지 않은 선수 칩을 끌어 열에 놓아도 입력된다. 입력된 선수는 칩 목록에서 빠진다.
 */
import { useId, useMemo, useState } from 'react'
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import type { Player, Team } from '@/application/types'
import { Button, InlineAlert, cx } from '@/components/ui'

export type DraftState = Record<string, string[]> // teamId → playerIds (픽 순서)

export function DraftBoard({
  teams,
  players,
  initial,
  saving,
  error,
  onSave,
}: {
  teams: Team[]
  players: Player[]
  initial: DraftState
  saving?: boolean
  error?: string | null
  onSave: (state: DraftState) => void
}) {
  const [draft, setDraft] = useState<DraftState>(initial)
  const [warning, setWarning] = useState<string | null>(null)
  const playerById = useMemo(() => new Map(players.map((p) => [p.id, p])), [players])
  const picked = new Set(Object.values(draft).flat())
  const available = players.filter((p) => !picked.has(p.id))
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 120, tolerance: 6 } }),
  )

  const add = (teamId: string, playerId: string) => {
    setWarning(null)
    if (picked.has(playerId)) {
      setWarning(`${playerById.get(playerId)?.name}은(는) 이미 뽑힌 선수입니다`)
      return
    }
    setDraft((d) => ({ ...d, [teamId]: [...(d[teamId] ?? []), playerId] }))
  }
  const remove = (teamId: string, playerId: string) =>
    setDraft((d) => ({ ...d, [teamId]: (d[teamId] ?? []).filter((p) => p !== playerId) }))
  const onDragEnd = (e: DragEndEvent) => {
    if (e.over) add(String(e.over.id), String(e.active.id))
  }

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {teams.map((t) => (
          <TeamColumn
            key={t.id}
            team={t}
            picks={draft[t.id] ?? []}
            playerById={playerById}
            available={available}
            onAdd={(pid) => add(t.id, pid)}
            onRemove={(pid) => remove(t.id, pid)}
          />
        ))}
      </div>
      {warning && (
        <div className="mt-2">
          <InlineAlert tone="warn">{warning}</InlineAlert>
        </div>
      )}
      <div className="mt-4 rounded-[14px] border border-slate-200 bg-slate-50 p-3.5">
        <p className="mb-2.5 text-[13px] font-bold">
          아직 뽑히지 않은 선수 {available.length}명 · 끌어서 팀 열에 놓으세요
        </p>
        <div className="flex flex-wrap gap-1.5">
          {available.map((p) => (
            <DraggableChip key={p.id} player={p} />
          ))}
        </div>
      </div>
      {error && (
        <div className="mt-3">
          <InlineAlert>{error}</InlineAlert>
        </div>
      )}
      <div className="mt-4 flex justify-end">
        <Button loading={saving} onClick={() => onSave(draft)}>
          드래프트 저장
        </Button>
      </div>
    </DndContext>
  )
}

function TeamColumn({
  team,
  picks,
  playerById,
  available,
  onAdd,
  onRemove,
}: {
  team: Team
  picks: string[]
  playerById: Map<string, Player>
  available: Player[]
  onAdd: (pid: string) => void
  onRemove: (pid: string) => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: team.id })
  const [text, setText] = useState('')
  const listId = useId()
  const commit = () => {
    const name = text.trim()
    if (!name) return
    const p = available.find((x) => x.name === name)
    if (p) {
      onAdd(p.id)
      setText('')
    }
  }
  return (
    <div
      ref={setNodeRef}
      className={cx(
        'flex flex-col gap-1.5 rounded-[14px] border p-3 transition-colors',
        isOver ? 'border-brand-700 bg-brand-50' : 'border-slate-200 bg-slate-50',
      )}
    >
      <p className="flex items-baseline justify-between border-b border-slate-200 pb-2">
        <span className="text-[17px] font-black">{team.name}팀</span>
        <span className="text-xs text-slate-500">{picks.length}명</span>
      </p>
      <ol className="flex flex-col gap-1.5">
        {picks.map((pid, i) => {
          const isCaptain = pid === team.captain_player_id
          return isCaptain ? (
            <li
              key={pid}
              className="flex h-10 items-center gap-2 rounded-[10px] bg-brand-900 px-2.5 text-sm font-bold text-white"
            >
              <span className="rounded-md bg-accent-200 px-1.5 py-0.5 text-[11px] text-accent-900">주장</span>
              <span className="truncate">{playerById.get(pid)?.name}</span>
            </li>
          ) : (
            <li
              key={pid}
              className="grid h-10 grid-cols-[24px_minmax(0,1fr)_40px] items-center rounded-[10px] border border-slate-200 bg-white pl-2.5 text-sm font-bold"
            >
              <span className="tabular font-display text-base text-brand-700">{i + 1}</span>
              <span className="truncate">{playerById.get(pid)?.name}</span>
              <button
                type="button"
                onClick={() => onRemove(pid)}
                aria-label={`${playerById.get(pid)?.name} 빼기`}
                className="h-10 w-10 rounded-[10px] text-base font-normal text-slate-500 hover:bg-slate-100"
              >
                ×
              </button>
            </li>
          )
        })}
      </ol>
      <div className="flex gap-1.5">
        <input
          list={listId}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
          onBlur={commit}
          placeholder="이름 입력 또는 끌어 놓기"
          aria-label={`${team.name}팀에 선수 추가`}
          className="h-11 min-w-0 flex-1 rounded-[10px] border border-dashed border-brand-200 bg-white px-2.5 text-sm outline-none focus:border-brand-700"
        />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={commit}
          className="h-11 shrink-0 rounded-[10px] bg-brand-50 px-3 text-[13px] font-bold text-brand-900 hover:bg-brand-100"
        >
          추가
        </button>
      </div>
      <datalist id={listId}>
        {available.map((p) => (
          <option key={p.id} value={p.name} />
        ))}
      </datalist>
    </div>
  )
}

function DraggableChip({ player }: { player: Player }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: player.id })
  return (
    <span
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
      className={cx(
        'inline-flex min-h-10 cursor-grab touch-none items-center rounded-full border border-slate-300 bg-white px-3.5 text-sm font-bold hover:border-brand-500',
        isDragging && 'z-50 border-brand-700 shadow-lg',
      )}
    >
      {player.name}
    </span>
  )
}
