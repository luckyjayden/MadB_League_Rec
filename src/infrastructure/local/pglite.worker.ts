/// <reference lib="webworker" />
/** SharedWorker를 지원하지 않는 브라우저용(탭 하나만 사용 가능). */
import { createHost, reply, type HostRequest } from './dbHost'

declare const self: DedicatedWorkerGlobalScope
const handle = createHost()

self.onmessage = async (msg: MessageEvent<HostRequest>) =>
  reply((m) => self.postMessage(m), await handle(msg.data))
