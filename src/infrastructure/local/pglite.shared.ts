/// <reference lib="webworker" />
/** 로컬 모드 DB SharedWorker: 같은 이름으로 연 모든 탭이 이 PGlite 하나를 쓴다. */
import { createHost, reply, type HostRequest } from './dbHost'

declare const self: SharedWorkerGlobalScope
const handle = createHost()

self.onconnect = (e: MessageEvent) => {
  const port = e.ports[0]!
  port.onmessage = async (msg: MessageEvent<HostRequest>) =>
    reply((m) => port.postMessage(m), await handle(msg.data))
  port.start()
}
