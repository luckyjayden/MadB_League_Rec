import { useEffect, useState } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const DISMISS_KEY = 'madb.install.dismissed'

function isStandalone() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
}

function readDismissed() {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

/** PWA 설치 안내: Android/Chrome은 설치 버튼, iOS Safari는 "공유 → 홈 화면에 추가" 안내 */
export function InstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null)
  const [dismissed, setDismissed] = useState(readDismissed)

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault()
      setDeferred(e as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  if (dismissed || isStandalone()) return null
  if (!deferred && !isIos()) return null

  const dismiss = () => {
    setDismissed(true)
    try {
      localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      /* 저장 실패해도 이번 화면에서는 닫힌다 */
    }
  }

  return (
    <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 p-3">
      <div className="mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-slate-900 p-3 text-white shadow-xl">
        <div className="flex-1 text-sm">
          <p className="font-bold">홈 화면에 추가하세요</p>
          <p className="text-slate-300">
            {deferred
              ? '앱처럼 주소창 없이 열리고 기록지를 전체화면으로 쓸 수 있습니다.'
              : 'Safari 하단의 공유 버튼 → "홈 화면에 추가"를 누르세요.'}
          </p>
        </div>
        {deferred && (
          <button
            type="button"
            className="min-h-11 rounded-xl bg-accent-200 px-3 font-bold text-slate-900"
            onClick={async () => {
              await deferred.prompt()
              setDeferred(null)
            }}
          >
            설치
          </button>
        )}
        <button
          type="button"
          onClick={dismiss}
          aria-label="설치 안내 닫기"
          className="min-h-11 min-w-11 rounded-xl text-slate-300"
        >
          ✕
        </button>
      </div>
    </div>
  )
}
