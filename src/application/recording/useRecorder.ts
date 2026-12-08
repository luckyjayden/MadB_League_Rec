import { useEffect, useState, useSyncExternalStore } from 'react'
import { useBackend } from '@/app/BackendContext'
import { EventQueue } from '@/infrastructure/offline/eventQueue'
import { RecorderEngine, type RecorderState } from './recorderEngine'
import type { Side } from '../types'

const noopSubscribe = () => () => {}
const EMPTY: RecorderState | null = null

let queuePromise: Promise<EventQueue> | null = null
function sharedQueue() {
  queuePromise ??= EventQueue.open()
  return queuePromise
}

/** 기록자(side 지정) 또는 관전자(side = null)로 경기에 연결한다 */
export function useRecorder(gameId: string | undefined, side: Side | null, userId: string | null) {
  const backend = useBackend()
  const [engine, setEngine] = useState<RecorderEngine | null>(null)

  useEffect(() => {
    if (!gameId) return
    let alive = true
    let created: RecorderEngine | null = null
    void (async () => {
      const queue = side ? await sharedQueue() : null
      if (!alive) return
      created = new RecorderEngine({ backend, gameId, side, userId, queue })
      setEngine(created)
      await created.start()
    })()
    return () => {
      alive = false
      created?.stop()
      setEngine(null)
    }
  }, [backend, gameId, side, userId])

  const state = useSyncExternalStore(engine?.subscribe ?? noopSubscribe, () => engine?.getState() ?? EMPTY)
  return { engine, state }
}
