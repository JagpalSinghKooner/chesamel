// Site search (#13): the header's search button, the panel it opens, and the
// Pagefind index built with the site.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { insights } from './search-titles';

const WCAG_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const searchButton = (page: Page) => page.locator('header').getByRole('button', { name: 'Search' });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Search' });
const resultLinks = (page: Page) => panel(page).locator('.pf-result-link');

// Asks the index directly, through Pagefind's own API, for the addresses of
// each query's results, best first.
async function ask(page: Page, queries: string[]): Promise<string[][]> {
  return page.evaluate(async (queries) => {
    // Served by the built site, so not a module TypeScript can see.
    const bundle: string = '/pagefind/pagefind.js';
    const pagefind = await import(/* @vite-ignore */ bundle);
    await pagefind.init();
    const answers: string[][] = [];
    for (const query of queries) {
      const { results } = await pagefind.search(query);
      answers.push(await Promise.all(results.slice(0, 3).map(async (r: { data: () => Promise<{ url: string }> }) => (await r.data()).url)));
    }
    return answers;
  }, queries);
}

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

// Words only, for comparing titles.
const words = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const titleAt = new Map(insights.map((i) => [i.href, words(i.title)]));

test('every Insight is the first result for its own title', async ({ page }) => {
  await page.goto('/404');
  const answers = await ask(page, insights.map((i) => i.title));
  // Where another Insight's title holds the same words (a former news item
  // posted twice, a Webinar named after a post), either may come first, and
  // the other must follow it.
  const missed = insights
    .filter((insight, n) => {
      const answer = answers[n];
      const place = answer.indexOf(insight.href);
      if (place === 0) return false;
      return place === -1 || !answer.slice(0, place).every((href) => titleAt.get(href)?.includes(words(insight.title)));
    })
    .map((i) => `${i.title} (${i.href})`);
  expect(insights.length).toBeGreaterThan(200);
  expect(missed).toEqual([]);
});

test('an Insight whose text never repeats its title is found by the title', async ({ page }) => {
  // This Webinar is a video with no written text, so its title is all there is.
  await page.goto('/404');
  const [answer] = await ask(page, ['Cloud Predictions for a Transitioning Year']);
  expect(answer[0]).toBe('/webinars/chesamel-in-discussion-cloud-predictions-for-a-transitioning-year/');
});

test('the index holds each page’s own content, not its header, footer or buttons', async ({ page }) => {
  await page.goto('/404');
  // A header menu, footer lines and buttons on many pages: none is found.
  const phrases = ['"Culture & Careers"', '"All rights reserved"', '"Cookie settings"', '"min read"', '"Back to Case Studies"'];
  expect(await ask(page, phrases)).toEqual(phrases.map(() => []));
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

test('on a phone the search button is in the menu, and "close search" closes the panel', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/culture/');
  await page.getByRole('button', { name: 'Menu' }).click();
  await search(page, 'Cloudscene');
  await expect(resultLinks(page).first()).toHaveAttribute('href', '/case-studies/targeted-marketing-for-cloudscene/');
  // A phone has no Escape key, so the panel's own button closes it.
  await panel(page).getByRole('button', { name: 'close search' }).click();
  await expect(panel(page)).toBeHidden();
  await expect(searchButton(page)).toBeFocused();
});

test('the number of results is announced', async ({ page }) => {
  await page.goto('/');
  await searchButton(page).click();
  const box = panel(page).getByRole('searchbox');
  await expect(box).toBeFocused();
  // Pagefind says the count in a live region for a moment, then clears it, so
  // everything said there is recorded.
  await page.evaluate(() => {
    const said: string[] = ((window as unknown as { said: string[] }).said = []);
    new MutationObserver(() => {
      for (const region of document.querySelectorAll('[data-pagefind-announcer] [aria-live]')) if (region.textContent) said.push(region.textContent);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await box.fill('Cloudscene');
  await expect(panel(page).locator('pagefind-summary')).toContainText(/\d+ results? for Cloudscene/);
  await expect.poll(() => page.evaluate(() => (window as unknown as { said: string[] }).said)).toContainEqual(expect.stringMatching(/\d+ results? for Cloudscene/));
});

test('if search fails to load, the panel says so and can try again', async ({ page }) => {
  await page.route('**/pagefind/pagefind-component-ui.js', (route) => route.abort());
  await page.goto('/');
  await searchButton(page).click();
  const alert = panel(page).getByRole('alert');
  await expect(alert).toContainText('Search couldn’t load.');

  await page.unrouteAll();
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(alert).toBeHidden();
  const box = panel(page).getByRole('searchbox');
  await expect(box).toBeFocused();
  await box.fill('Cloudscene');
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
