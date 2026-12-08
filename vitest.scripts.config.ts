import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

/** 생성 스크립트 전용 (npm run seed:sql) */
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { globals: true, environment: 'node', include: ['scripts/**/*.gen.ts'], testTimeout: 120000 },
})
