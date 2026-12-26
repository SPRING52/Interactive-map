import { defineConfig } from '@playwright/test'
import base from './playwright.config'
const url = 'http://127.0.0.1:4186'
export default defineConfig({
  ...base,
  testMatch: '**/team.spec.ts',
  testIgnore: [],
  use: { ...base.use, baseURL: url },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4186 --strictPort',
    url,
    env: {
      VITE_SUPABASE_URL: 'https://helsinki-test.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_browser_fixture',
    },
  },
})
