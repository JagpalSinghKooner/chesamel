// Site search (#13): the header's search button, the panel it opens, and the
// Pagefind index built with the site.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const searchButton = (page: Page) => page.locator('header').getByRole('button', { name: 'Search' });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Search' });
const resultLinks = (page: Page) => panel(page).locator('.pf-result-link');

async function search(page: Page, query: string) {
  await searchButton(page).click();
  const box = panel(page).getByRole('searchbox');
  await expect(box).toBeFocused();
  await box.fill(query);
  await expect(resultLinks(page).first()).toBeVisible();
}

// One known item of each kind, found by its title and by a phrase from its body.
const finds = [
  { kind: 'Blog Post', title: 'Say-Do Gap', body: 'Supermetrics', href: '/the-marketing-say-do-gap-the-2026-state-of-ai-in-b2b-marketing/' },
  { kind: 'Page', title: 'Modern Slavery Statement', body: 'debt bondage', href: '/modern-slavery-statement/' },
  { kind: 'Case Study', title: 'Targeted Marketing for Cloudscene', body: 'Cloudscene', href: '/case-studies/targeted-marketing-for-cloudscene/' },
  { kind: 'Podcast', title: 'Stress Awareness at Work', body: 'Mandana Ahmadi', href: '/podcasts/stress-awareness-at-work/' },
  { kind: 'Webinar', title: 'What Does COP27 Mean', body: 'COP27', href: '/webinars/what-does-cop27-mean-for-your-business/' },
  { kind: 'Report', title: 'Agile Marketing', body: 'agile', href: '/reports/agile-marketing/' },
];

for (const { kind, title, body, href } of finds) {
  test(`search finds a ${kind} by its title and its text`, async ({ page }) => {
    await page.goto('/');
    await search(page, title);
    await expect(resultLinks(page).first()).toHaveAttribute('href', href);
    await panel(page).getByRole('searchbox').fill(body);
    await expect(panel(page).locator(`.pf-result-link[href="${href}"]`)).toHaveCount(1);
  });
}

test('the index holds each page’s main content only, not its header or footer', async ({ page }) => {
  await page.goto('/who-we-are/');
  // Pagefind indexes only what is inside data-pagefind-body.
  await expect(page.locator('[data-pagefind-body]')).toHaveCount(1);
  await expect(page.locator('main[data-pagefind-body]')).toHaveCount(1);
});

test('the panel is a labelled modal dialog: focus moves in, stays in, and returns to the button', async ({ page }) => {
  await page.goto('/who-we-are/');
  const button = searchButton(page);
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await button.click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toHaveAttribute('aria-modal', 'true');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(panel(page).getByRole('searchbox')).toBeFocused();

  // Tab never leaves the panel.
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await panel(page).evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-expanded', 'false');

  // "close search" closes it too.
  await button.press('Enter');
  await panel(page).getByRole('button', { name: 'close search' }).click();
  await expect(panel(page)).toBeHidden();
  await expect(button).toBeFocused();
});

test('on a phone the search button is in the menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/culture/');
  await page.getByRole('button', { name: 'Menu' }).click();
  await search(page, 'Cloudscene');
  await expect(resultLinks(page).first()).toHaveAttribute('href', '/case-studies/targeted-marketing-for-cloudscene/');
});

test('search makes no request to another site', async ({ page, baseURL }) => {
  const elsewhere: string[] = [];
  const origin = new URL(baseURL!).origin;
  // Cloudflare's analytics beacon is the one script from elsewhere on every page (#12).
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin !== origin && url.protocol.startsWith('http') && url.hostname !== 'static.cloudflareinsights.com') elsewhere.push(request.url());
  });
  await page.goto('/');
  await search(page, 'transformation');
  await page.waitForLoadState('networkidle');
  expect(elsewhere).toEqual([]);
});

test('the open panel, with results, has no WCAG AA violations', async ({ page }) => {
  await page.goto('/insights/');
  await search(page, 'marketing');
  const results = await new AxeBuilder({ page }).include('[data-search-panel]').withTags(WCAG_AA).analyze();
  expect(results.violations).toEqual([]);
});
