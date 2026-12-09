import { defineConfig } from '@playwright/test';

// End-to-end tests for the whole app. See e2e/README.md.
//
// Safety: the test server gets its own database (prisma/e2e.db, rebuilt on
// every run), its own build folder (.next-e2e) and port (3100), and every
// Salesforce and email setting points at a dead local address. Nothing here
// can touch dev.db, the Salesforce Sandbox, or send a real email.

const PORT = 3100;
const BASE_URL = `http://localhost:${PORT}`;
const DEAD = 'http://127.0.0.1:9'; // nothing listens here, so calls fail at once

export default defineConfig({
  testDir: './specs',
  outputDir: './test-results',
  // One shared database, so tests run one at a time in a fixed order.
  workers: 1,
  fullyParallel: false,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: './report', open: 'never' }], ['json', { outputFile: './test-results/results.json' }]],
  use: {
    baseURL: BASE_URL,
    // System Chrome, so no browser download is needed. Set E2E_BROWSER_CHANNEL=chromium to use Playwright's own.
    channel: process.env.E2E_BROWSER_CHANNEL ?? 'chrome',
    timezoneId: 'America/Chicago',
    locale: 'en-US',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'setup', testDir: '.', testMatch: /auth\.setup\.ts/ },
    { name: 'e2e', dependencies: ['setup'] },
  ],
  webServer: {
    // Rebuilds the test database, then builds and serves the app in production mode.
    command: 'node e2e/prepare-db.mjs && next build && next start -p ' + PORT,
    cwd: '..',
    url: `${BASE_URL}/api/health`,
    timeout: 300_000,
    reuseExistingServer: false,
    stdout: 'ignore',
    stderr: 'pipe',
    env: {
      NEXT_DIST_DIR: '.next-e2e',
      DATABASE_URL: 'file:./e2e.db',
      NEXTAUTH_URL: BASE_URL,
      NEXTAUTH_SECRET: 'e2e-only-secret-not-used-anywhere-else',
      CASEWORKER_SOURCE: 'local',
      SF_LOGIN_URL: DEAD,
      SF_DOMAIN_URL: DEAD,
      SF_INSTANCE_URL: DEAD,
      SF_CLIENT_ID: 'e2e-disabled',
      SF_CLIENT_SECRET: 'e2e-disabled',
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASSWORD: '',
      MAIL_FROM: '',
    },
  },
});
