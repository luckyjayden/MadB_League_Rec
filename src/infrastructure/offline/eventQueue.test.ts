import { EventQueue } from './eventQueue'

const base = {
  game_id: 'g1',
  team_id: 't1',
  player_id: 'p1',
  stat: 'fg2' as const,
  delta: 1,
  quarter: 1,
  undo_of: null,
}

describe('오프라인 대기열', () => {
  it('기기 ID는 유지되고, 기기 순번은 단조 증가한다', async () => {
    const q = await EventQueue.open(`q-${crypto.randomUUID()}`)
    const id = await q.deviceId()
    expect(await q.deviceId()).toBe(id)
    const a = await q.enqueue(base)
    const b = await q.enqueue({ ...base, game_id: 'g2' })
    expect([a.device_seq, b.device_seq]).toEqual([1, 2])
    expect(a.device_id).toBe(id)
  })

  it('경기별로 순서대로 조회하고, ACK 받은 것만 지운다', async () => {
    const name = `q-${crypto.randomUUID()}`
    const q = await EventQueue.open(name)
    const e1 = await q.enqueue(base)
    await q.enqueue({ ...base, game_id: 'other' })
    const e3 = await q.enqueue(base)
    expect((await q.list('g1')).map((e) => e.device_seq)).toEqual([e1.device_seq, e3.device_seq])
    await q.remove([e1.device_seq])
    expect((await q.list('g1')).map((e) => e.id)).toEqual([e3.id])
    q.close()
    // 다시 열어도(새로고침) 남아 있다
    const again = await EventQueue.open(name)
    expect(await again.count()).toBe(2)
    const next = await again.enqueue(base)
    expect(next.device_seq).toBe(4)
  })
})
