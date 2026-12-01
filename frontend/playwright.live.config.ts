import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.live.pw.ts',
  workers: 1,
  use: {
    baseURL: process.env.TRANSPORMAP_LIVE_ORIGIN || 'http://localhost:5173',
    channel: 'chrome',
    headless: true,
  },
});
