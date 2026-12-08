import { defineConfig, devices } from '@playwright/test';
const emulator = {
  FIREBASE_ADMIN_PROJECT_ID: 'demo-uts-locker',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  FIREBASE_DATABASE_EMULATOR_HOST: '127.0.0.1:9000',
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-uts-locker',
  NEXT_PUBLIC_FIREBASE_API_KEY: 'local-emulator-only',
  NEXT_PUBLIC_FIREBASE_APP_ID: '1:123:web:test',
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'demo-uts-locker.firebaseapp.com',
  NEXT_PUBLIC_FIREBASE_DATABASE_URL: 'https://demo-uts-locker-default-rtdb.firebaseio.com',
  NEXT_PUBLIC_FIREBASE_ADMIN_EMAIL: 'test-admin@example.test',
  NEXT_PUBLIC_USE_FIREBASE_EMULATORS: 'true',
  ESP_INTEGRATION_ENABLED: 'true',
  NEXT_TELEMETRY_DISABLED: '1',
};
Object.assign(process.env, emulator);
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 35000,
  expect: { timeout: 10000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:3000', channel: 'chrome', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: false,
    timeout: 120000,
    env: emulator,
  },
});
