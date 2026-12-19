import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  expect: { timeout: 7000 },
  use: {
    actionTimeout: 8000,
    baseURL: 'http://127.0.0.1:4387',
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    locale: 'zh-CN',
    screenshot: 'only-on-failure',
  },
  timeout: 45000,
  webServer: {
    command: 'node server/index.mjs',
    url: 'http://127.0.0.1:4387/api/state',
    env: { PORT: '4387', DB_PATH: ':memory:', RELAY_ANTI_ABUSE: 'off' },
    reuseExistingServer: false,
  },
})
