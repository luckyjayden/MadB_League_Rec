import { useRegisterSW } from 'virtual:pwa-register/react'

/** 새 버전이 배포되면 새로고침 안내. 기록 중 강제 새로고침은 하지 않는다. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW()
  if (!needRefresh) return null
  return (
    <div role="status" className="fixed inset-x-0 top-16 z-30 flex justify-center px-3">
      <div className="flex items-center gap-3 rounded-2xl bg-white px-4 py-2 text-sm shadow-lg ring-1 ring-slate-200">
        <span>새 버전이 있습니다.</span>
        <button
          type="button"
          className="font-bold text-brand-700"
          onClick={() => void updateServiceWorker(true)}
        >
          새로고침
        </button>
        <button type="button" className="text-slate-500" onClick={() => setNeedRefresh(false)}>
          나중에
        </button>
      </div>
    </div>
  )
}
