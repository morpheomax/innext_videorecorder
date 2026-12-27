import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the production build (`astro preview`).
 * Chromium uses fake camera, microphone and screen so recording works headless.
 * First run: `npx playwright install chromium`.
 * E2E_BASE_URL runs the same tests against a deployed site (e.g. https://video.innext.cl) without a local server.
 */
const remote = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: remote ?? 'http://127.0.0.1:4329',
    // On the deployed site the analytics notice would cover the timeline: answer it beforehand.
    ...(remote ? { storageState: { cookies: [], origins: [{ origin: new URL(remote).origin, localStorage: [{ name: 'sr-analytics-consent', value: 'denied' }] }] } } : {}),
    acceptDownloads: true,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        launchOptions: {
          // Optional: point to an already installed Chromium/Chrome instead of downloading one.
          executablePath: process.env.PW_CHROMIUM_PATH || undefined,
          args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            '--auto-select-desktop-capture-source=Entire screen',
            '--enable-usermedia-screen-capturing',
          ],
        },
      },
    },
  ],
  webServer: remote
    ? undefined
    : {
        command: 'npm run build && npx astro preview --ignore-lock --host 127.0.0.1 --port 4329',
        url: 'http://127.0.0.1:4329/studio/',
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
});
