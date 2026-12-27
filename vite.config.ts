import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const supabaseConfigured = Boolean(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY)
  // 운영(supabase) 빌드에서는 로컬 모드(PGlite·개발용 로그인) 코드를 번들에서 제거한다.
  const allowLocal = env.VITE_DATA_MODE === 'local' || (!env.VITE_DATA_MODE && !supabaseConfigured)

  return {
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    define: { __ALLOW_LOCAL_MODE__: JSON.stringify(allowLocal) },
    optimizeDeps: { exclude: ['@electric-sql/pglite'] },
    worker: { format: 'es' },
    build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
        manifest: {
          name: 'Mad.B 농구 리그',
          short_name: 'Mad.B 리그',
          description: '시즌제 농구 리그 실시간 기록·스코어보드·순위',
          lang: 'ko',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'any',
          background_color: '#f7f6ef',
          theme_color: '#157a45',
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/auth\//],
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          // 로컬 모드용 PGlite 자산(수 MB)은 미리 캐시하지 않는다
          globIgnores: ['**/pglite*', '**/*.wasm', '**/*.data', '**/*.tar.gz'],
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          // 웹 글꼴은 처음 받은 뒤 캐시해 오프라인에서도 같은 모양을 유지한다(없으면 시스템 글꼴로 대체)
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'google-fonts',
                expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 365 },
              },
            },
            {
              // Pretendard: 주소에 버전이 고정돼 있어 내용이 바뀌지 않는다. 글자 묶음 파일이 많아 넉넉히 둔다
              urlPattern: /^https:\/\/cdn\.jsdelivr\.net\/gh\/orioncactus\/pretendard@.*/,
              handler: 'CacheFirst',
              options: {
                cacheName: 'pretendard',
                cacheableResponse: { statuses: [0, 200] },
                expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 365 },
              },
            },
          ],
        },
      }),
    ],
    server: { port: 5173 },
    preview: { port: 4173 },
  }
})
