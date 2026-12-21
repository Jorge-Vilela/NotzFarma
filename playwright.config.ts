import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: process.env.NOTZ_TEST_DEV === 'true' ? 'http://127.0.0.1:3011' : 'http://127.0.0.1:3000',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: {
    command: 'npm run dev',
    url: process.env.NOTZ_TEST_DEV === 'true' ? 'http://127.0.0.1:3011' : 'http://127.0.0.1:3000',
    reuseExistingServer: true,
    timeout: 120000,
  },
});
