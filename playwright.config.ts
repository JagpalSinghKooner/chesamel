import { defineConfig, devices } from '@playwright/test';
import { portProblem } from './scripts/port-check';

// PORT lets tests run while `astro dev` holds the default port.
const PORT = Number(process.env.PORT ?? 4321);

// Set BASE_URL to test a deployed site (a Preview) instead of a local build.
const BASE_URL = process.env.BASE_URL;

// NO_WEB_SERVER=1 runs specs that never visit the site (the engine's) with no
// build or server: ci.yml sets it when a pull request touches only those (#792).
const NO_WEB_SERVER = process.env.NO_WEB_SERVER === '1';

// Fail at once, naming the holder, when another process holds PORT (#180), instead
// of waiting out the web server's timeout. Only in the main process: each worker
// loads this file too, while our own server holds the port.
if (!BASE_URL && !NO_WEB_SERVER && process.env.TEST_WORKER_INDEX === undefined) {
  const problem = portProblem(PORT);
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
}

export default defineConfig({
  testDir: './tests',
  forbidOnly: !!process.env.CI,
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
  webServer: BASE_URL || NO_WEB_SERVER
    ? undefined
    : {
        command: `npm run build && npm run serve -- ${PORT}`,
        url: `http://localhost:${PORT}`,
        reuseExistingServer: false,
        // The build resizes every photo a page shows (#220): over a minute on
        // a fresh checkout, with no image cache.
        timeout: 360_000,
      },
});
