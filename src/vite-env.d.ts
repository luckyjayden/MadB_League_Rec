/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare const __ALLOW_LOCAL_MODE__: boolean

interface ImportMetaEnv {
  readonly VITE_DATA_MODE?: string
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  readonly VITE_APP_NAME?: string
}
