import { defineConfig, devices } from '@playwright/test';

// PORT lets tests run while `astro dev` holds the default port.
const PORT = Number(process.env.PORT ?? 4321);

// Set BASE_URL to test a deployed site (a Preview) instead of a local build.
const BASE_URL = process.env.BASE_URL;

export default defineConfig({
  testDir: './tests',
  forbidOnly: !!process.env.CI,
  // #164 Q4: every test may run in any worker, so a CI shard's every-third-test
  // list (scripts/test-shard.ts) spreads over both its workers, not one per file.
  fullyParallel: true,
  retries: 0,
  // 2 CI workers (#46). Ticket 145 measured 4 on CI: no faster (11.1 and 12.0 min for 1639 tests, against
  // 9.9 min for 1563 at 2), since the runner's 4 vCPUs also build and serve the site.
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: BASE_URL ?? `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Tests run against a fresh production build, not the dev server, served
  // with Cloudflare Pages' rules (_redirects, /x to /x/, 404.html) so they see
  // what a Preview will serve. Never reuse a server already on the port: it may
  // be a stale build or the dev server.
  webServer: BASE_URL
    ? undefined
    : {
        command: `npm run build && npm run serve -- ${PORT}`,
        url: `http://localhost:${PORT}`,
        reuseExistingServer: false,
        timeout: 120_000,
      },
});
