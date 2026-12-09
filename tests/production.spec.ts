import { test, expect } from '@playwright/test';
import { pages } from './pages';
import { collectPageErrors } from './production-console';
import { checkRunId, checkUrl } from '../.github/agents/production-rules';

// The production check (#175, ADR-0010 decision 6), run only by
// .github/workflows/production-check.yml with BASE_URL set to production.
// The same three checks as smoke.spec.ts (status 200, a visible h1, no console
// error), but a console error counts only when its source is the site's own
// origin (#1184, tests/production-console.ts), and it doesn't fail on a slow `load`: production pulls its hero
// video and full-size images over a real network, and on a slow line some
// pages took over a minute to fire `load` while every check passed (#175's
// hiccup file). A timeout there would roll back a healthy site.
//
// Every page carries `?check=<run id>` (#216): without it, Cloudflare Pages
// answers a page missing from the current deploy from its edge cache of an
// earlier deploy for up to 7 days, so a deploy that drops pages passed.

const runId = checkRunId();

test.skip(!process.env.BASE_URL, 'Runs against a deployed site only (BASE_URL)');
// Room for a slow page plus the 30 seconds given to `load` below.
test.setTimeout(90_000);

for (const path of pages) {
  test(`${path} loads without errors`, async ({ page }) => {
    // Page errors, and console errors only from the site's own origin (#1184),
    // so a flaky off-site embed can't roll production back.
    const errors = collectPageErrors(page, process.env.BASE_URL!);

    // The page's HTML and its scripts, which run before DOMContentLoaded.
    const response = await page.goto(checkUrl(path, runId), { waitUntil: 'domcontentloaded' });

    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/Chesamel/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // Give images and media time to load, so a missing one still shows as a
    // console error, without failing the page for being slow.
    await page.waitForLoadState('load', { timeout: 30_000 }).catch(() => {});
    expect(errors).toEqual([]);
  });
}
