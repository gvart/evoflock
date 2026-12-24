import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'test',
  testMatch: '**/*.spec.ts',
  timeout: 30_000,
  workers: 1,
  use: { browserName: 'chromium', viewport: { width: 1100, height: 800 }, screenshot: 'only-on-failure' },
})
