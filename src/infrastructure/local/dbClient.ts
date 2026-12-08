import type { HostRequest, HostResponse } from './dbHost'

type Req = HostRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never

/** 탭 쪽 DB 클라이언트: 워커에 요청을 보내고 응답을 기다린다 */
export function connectDbHost(name: string) {
  let send: (msg: HostRequest) => void
  let listen: (cb: (msg: HostResponse) => void) => void
  if (typeof SharedWorker !== 'undefined') {
    const w = new SharedWorker(new URL('./pglite.shared.ts', import.meta.url), { type: 'module', name })
    send = (m) => w.port.postMessage(m)
    listen = (cb) => {
      w.port.onmessage = (e: MessageEvent<HostResponse>) => cb(e.data)
      w.port.start()
    }
  } else {
    const w = new Worker(new URL('./pglite.worker.ts', import.meta.url), { type: 'module', name })
    send = (m) => w.postMessage(m)
    listen = (cb) => {
      w.onmessage = (e: MessageEvent<HostResponse>) => cb(e.data)
    }
  }
  let seq = 0
  const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  listen((msg) => {
    const w = waiting.get(msg.id)
    if (!w) return
    waiting.delete(msg.id)
    if (msg.ok) w.resolve(msg.result)
    else w.reject(new Error(msg.error))
  })
  const request = <T>(req: Req): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const id = ++seq
      waiting.set(id, { resolve: resolve as (v: unknown) => void, reject })
      send({ ...req, id } as HostRequest)
    })
  return { request }
}
