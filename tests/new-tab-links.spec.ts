// Links that open in a new tab tell screen reader users so with
// "(opens in a new tab)", for screen readers only (#137). Links that stay in
// the same tab don't carry the words.
import { test, expect, type Page } from '@playwright/test';
import { pages } from './pages';

const words = '(opens in a new tab)';

const newTabLinks = (page: Page) => page.locator('a[target="_blank"]');

test.describe('every new-tab link says so to screen readers', () => {
  for (const path of pages) {
    test(path, async ({ page }) => {
      await page.goto(path);
      // Read from the DOM (aria-label, else the text), since a link hidden by a
      // filter or pager has no accessible name until it is shown.
      const names = await page.locator('a').evaluateAll((links) =>
        links.map((a) => ({ newTab: a.getAttribute('target') === '_blank', href: a.getAttribute('href'), name: a.getAttribute('aria-label') ?? a.textContent ?? '' })),
      );
      expect(names.filter((l) => l.newTab && !l.name.includes(words)).map((l) => l.href)).toEqual([]);
      // Same-tab links never carry the words.
      expect(names.filter((l) => !l.newTab && l.name.includes(words)).map((l) => l.href)).toEqual([]);
      // Every visible new-tab link's accessible name has them.
      for (const link of await newTabLinks(page).filter({ visible: true }).all()) {
        await expect(link).toHaveAccessibleName(/\(opens in a new tab\)/);
      }
    });
  }
});

test('the Components named in the request carry the words, and nothing visible shows them', async ({ page }) => {
  // The Spotify play button on a podcast card.
  await page.goto('/insights/podcasts/');
  const card = page.locator('[data-component="podcast-card"]').first();
  await expect(card.getByRole('link', { name: /^Play .* on Spotify \(opens in a new tab\)$/ })).toHaveCount(1);

  // The share buttons and the podcast platform links on a Podcast's page.
  await page.goto('/podcasts/stress-awareness-at-work/');
  for (const network of ['Facebook', 'X', 'LinkedIn', 'Pinterest']) {
    await expect(page.getByRole('link', { name: `Share on ${network} ${words}`, exact: true })).toHaveCount(1);
  }
  const platforms = page.locator('[data-component="platform-links"] a');
  expect(await platforms.count()).toBeGreaterThan(0);
  for (let i = 0; i < (await platforms.count()); i++) {
    await expect(platforms.nth(i)).toHaveAccessibleName(/\(opens in a new tab\)$/);
  }

  // The brand links and the team LinkedIn links keep theirs.
  await page.goto('/who-we-are/');
  const brands = page.getByRole('link', { name: /^visit website of .* \(opens in a new tab\)/ });
  expect(await brands.count()).toBeGreaterThan(0);
  await page.goto('/who-we-are/our-team/');
  await expect(page.getByRole('link', { name: `LinkedIn profile of John Cofie ${words}`, exact: true })).toHaveCount(1);
});

test('the words are never visible text', async ({ page }) => {
  for (const path of ['/insights/podcasts/', '/podcasts/stress-awareness-at-work/', '/who-we-are/']) {
    await page.goto(path);
    // Every text node carrying the words sits inside an sr-only span.
    const outside = await page.evaluate((w) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n = 0;
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.textContent?.includes(w) && !node.parentElement?.closest('.sr-only')) n++;
      }
      return n;
    }, words);
    expect(outside).toBe(0);
  }
});
