import { test, expect } from '@playwright/test';
import { collectPageErrors, isOwnConsoleError } from './production-console';

// #1184 (#1134, finding L5): the production check fails only on the site's own
// console errors, so a flaky off-site embed can't roll production back. Page
// errors (uncaught exceptions) still count, whoever threw them.

const SITE = 'https://site.test';
const EMBED = 'https://embed.test';

test.describe('isOwnConsoleError', () => {
  test('counts an error whose source is the site', () => {
    expect(isOwnConsoleError('error', `${SITE}/_astro/app.js`, SITE)).toBe(true);
    expect(isOwnConsoleError('error', `${SITE}/images/missing.webp`, `${SITE}/`)).toBe(true);
  });

  test('ignores an error whose source is another origin', () => {
    expect(isOwnConsoleError('error', `${EMBED}/player.js`, SITE)).toBe(false);
    expect(isOwnConsoleError('error', 'https://sub.site.test/x.js', SITE)).toBe(false);
  });

  test('ignores an error with no readable source', () => {
    expect(isOwnConsoleError('error', '', SITE)).toBe(false);
    expect(isOwnConsoleError('error', 'not a url', SITE)).toBe(false);
  });

  test('ignores anything that is not an error', () => {
    expect(isOwnConsoleError('warning', `${SITE}/x.js`, SITE)).toBe(false);
    expect(isOwnConsoleError('log', `${SITE}/x.js`, SITE)).toBe(false);
  });
});

test.describe('collectPageErrors on a real page', () => {
  test.beforeEach(async ({ page }) => {
    await page.route(`${SITE}/**`, (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/own.js') {
        return route.fulfill({ contentType: 'text/javascript', body: 'console.error("own script error");' });
      }
      if (url.pathname === '/throws.js') {
        return route.fulfill({ contentType: 'text/javascript', body: 'throw new Error("uncaught");' });
      }
      const scripts = url.searchParams.getAll('s').map((s) => `<script src="${s}"></script>`).join('');
      return route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>t</title><h1>t</h1>${scripts}` });
    });
    await page.route(`${EMBED}/**`, (route) =>
      route.fulfill({ contentType: 'text/javascript', body: 'console.error("embed error");' }),
    );
  });

  test("an off-site console error doesn't fail the check", async ({ page }) => {
    const logged: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') logged.push(msg.text());
    });
    const errors = collectPageErrors(page, SITE);
    await page.goto(`${SITE}/?s=${encodeURIComponent(`${EMBED}/player.js`)}`);
    await page.waitForLoadState('load');
    // The embed did log an error; the check doesn't count it.
    expect(logged).toEqual(['embed error']);
    expect(errors).toEqual([]);
  });

  test("the site's own console error still fails it", async ({ page }) => {
    const errors = collectPageErrors(page, SITE);
    await page.goto(`${SITE}/?s=${encodeURIComponent('/own.js')}&s=${encodeURIComponent(`${EMBED}/player.js`)}`);
    await page.waitForLoadState('load');
    expect(errors).toEqual(['own script error']);
  });

  test('a page error still fails it, whoever threw it', async ({ page }) => {
    const errors = collectPageErrors(page, SITE);
    await page.goto(`${SITE}/?s=${encodeURIComponent('/throws.js')}`);
    await page.waitForLoadState('load');
    expect(errors).toEqual(['uncaught']);
  });
});
