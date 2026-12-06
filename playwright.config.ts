import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: 'http://localhost:4173',
    channel: process.env.CI ? undefined : 'chrome',
    headless: true,
    trace: 'on-first-retry',
  },
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  webServer: [
    {
      command: 'node server/dist/index.js',
      url: 'http://127.0.0.1:3001/api/health',
      reuseExistingServer: false,
      env: {
        NODE_ENV: 'development',
        PORT: '3001',
        DATABASE_URL: 'file:./e2e.db',
        JWT_SECRET: 'e2e-test-secret-key-at-least-32-characters',
        CORS_ORIGINS: 'http://localhost:4173,http://127.0.0.1:4173',
      },
    },
    {
      command: 'npx vite preview --host localhost --port 4173 --strictPort',
      url: 'http://localhost:4173/',
      reuseExistingServer: false,
    },
  ],
});
