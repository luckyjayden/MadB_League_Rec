/**
 * 기록 이벤트 오프라인 대기열 (IndexedDB).
 * 입력은 서버 응답을 기다리지 않고 먼저 여기에 영속 저장된다. 서버 ACK를 받은 이벤트만 지운다.
 * 기기 순번(device_seq)은 대기열 저장과 같은 트랜잭션에서 증가시켜 기기 안에서 유일·단조 증가한다.
 */
import { openDB, type IDBPDatabase } from 'idb'
import type { StatType } from '@/domain/stats'

export interface QueuedEvent {
  device_seq: number
  id: string
  device_id: string
  game_id: string
  team_id: string
  player_id: string
  stat: StatType
  delta: number
  quarter: number
  client_created_at: string
  undo_of: string | null
}

export type NewQueuedEvent = Omit<QueuedEvent, 'device_seq' | 'device_id' | 'id' | 'client_created_at'> & {
  id?: string
}

interface Meta {
  key: string
  value: string | number
}

export class EventQueue {
  private constructor(private readonly db: IDBPDatabase) {}

  static async open(name = 'madb-recorder'): Promise<EventQueue> {
    const db = await openDB(name, 1, {
      upgrade(d) {
        const q = d.createObjectStore('queue', { keyPath: 'device_seq' })
        q.createIndex('game_id', 'game_id')
        d.createObjectStore('meta', { keyPath: 'key' })
      },
    })
    return new EventQueue(db)
  }

  async deviceId(): Promise<string> {
    const tx = this.db.transaction('meta', 'readwrite')
    const existing = (await tx.store.get('deviceId')) as Meta | undefined
    if (existing) {
      await tx.done
      return String(existing.value)
    }
    const id = `dev-${crypto.randomUUID()}`
    await tx.store.put({ key: 'deviceId', value: id } satisfies Meta)
    await tx.done
    return id
  }

  async enqueue(input: NewQueuedEvent): Promise<QueuedEvent> {
    const deviceId = await this.deviceId()
    const tx = this.db.transaction(['queue', 'meta'], 'readwrite')
    const meta = tx.objectStore('meta')
    const cur = ((await meta.get('seq')) as Meta | undefined)?.value
    const seq = (typeof cur === 'number' ? cur : 0) + 1
    const event: QueuedEvent = {
      ...input,
      id: input.id ?? crypto.randomUUID(),
      device_id: deviceId,
      device_seq: seq,
      client_created_at: new Date().toISOString(),
    }
    await meta.put({ key: 'seq', value: seq } satisfies Meta)
    await tx.objectStore('queue').put(event)
    await tx.done
    return event
  }

  async list(gameId?: string): Promise<QueuedEvent[]> {
    const all = gameId
      ? ((await this.db.getAllFromIndex('queue', 'game_id', gameId)) as QueuedEvent[])
      : ((await this.db.getAll('queue')) as QueuedEvent[])
    return all.sort((a, b) => a.device_seq - b.device_seq)
  }

  async remove(seqs: number[]): Promise<void> {
    if (!seqs.length) return
    const tx = this.db.transaction('queue', 'readwrite')
    await Promise.all(seqs.map((s) => tx.store.delete(s)))
    await tx.done
  }

  async count(gameId?: string): Promise<number> {
    return (await this.list(gameId)).length
  }

  close(): void {
    this.db.close()
  }
}
