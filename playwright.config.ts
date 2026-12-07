import { defineConfig } from '@playwright/test';

const e2eDbUrl =
  process.env.E2E_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/farmer_connect_e2e?schema=public';
const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';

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
      url: 'http://127.0.0.1:3001/api/health/ready',
      reuseExistingServer: false,
      env: {
        NODE_ENV: 'development',
        PORT: '3001',
        DATABASE_URL: e2eDbUrl,
        DIRECT_URL: e2eDbUrl,
        REDIS_URL: redisUrl,
        JWT_SECRET: 'e2e-test-secret-key-at-least-32-characters',
        JWT_REFRESH_SECRET: 'e2e-test-refresh-secret-at-least-32-chars',
        OTP_PROVIDER: 'mock',
        STORAGE_PROVIDER: 'local',
        KYC_PROVIDER: 'sandbox',
        MAPS_PROVIDER: 'mock',
        PAYMENT_PROVIDER: 'mock',
        RAZORPAY_MODE: 'test',
        RAZORPAY_WEBHOOK_SECRET: 'e2e-razorpay-webhook-secret-32chars',
        API_PUBLIC_URL: 'http://127.0.0.1:3001',
        REQUIRE_VERIFIED_FARMER_TO_PUBLISH: 'false',
        CORS_ORIGINS: 'http://localhost:4173,http://127.0.0.1:4173',
        LOG_LEVEL: 'warn',
      },
    },
    {
      command: 'npx vite preview --host localhost --port 4173 --strictPort',
      url: 'http://localhost:4173/',
      reuseExistingServer: false,
    },
  ],
});
