import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:5193', channel: process.platform === 'win32' ? 'msedge' : undefined },
  globalSetup: './e2e/setup.ts'
});
