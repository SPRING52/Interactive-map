import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  testIgnore: '**/team.spec.ts',
  workers: 1,
  timeout: 85000,
  use: {
    baseURL: 'http://127.0.0.1:4174',
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4174 --strictPort',
    url: 'http://127.0.0.1:4174',
    reuseExistingServer: true,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1366, height: 800 }, colorScheme: 'light' } },
    {
      name: 'touch',
      use: {
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        reducedMotion: 'reduce',
        colorScheme: 'dark',
      },
    },
  ],
})
