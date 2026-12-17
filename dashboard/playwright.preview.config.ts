import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/preview',
  workers: 1,
  timeout: 30000,
  use: { baseURL: 'http://127.0.0.1:3000', channel: 'chrome', trace: 'retain-on-failure' },
  reporter: 'list',
  webServer: {
    command: 'npm run dev',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: true,
    env: { LOCAL_UI_PREVIEW: 'true', NEXT_PUBLIC_FIREBASE_API_KEY: '' },
  },
});
