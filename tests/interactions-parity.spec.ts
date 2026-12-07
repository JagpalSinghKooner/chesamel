import { test, expect, type Locator, type Page } from '@playwright/test';

// Interactions parity (#89, part of #70): the six "Back to live: #70" rows,
// each copied from live by mouse, touch width and keyboard.

const bg = (l: Locator) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
const colour = (l: Locator) => l.evaluate((e) => getComputedStyle(e).color);
const box = async (l: Locator) => (await l.boundingBox())!;
// Waits out live's 0.3s fades before reading a hovered value: until no
// transition or animation that has an end is running (#338; a fixed 400ms
// read the tile one step short of Indigo on a slow runner). Endless ones,
// such as the logo marquee, are ignored.
const settle = (page: Page) =>
  page.waitForFunction(
    () => !document.getAnimations().some((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime)),
    undefined,
    { timeout: 5000 },
  );

test.describe('delivery model tiles (Pillar pages)', () => {
  const tiles = (page: Page) => page.locator('[data-component="delivery-model-tile"]');

  for (const width of [1440, 390]) {
    test(`at ${width}px the text shows only on hover, over Indigo with the reverse icon`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/services/marketing-engine/');
      const tile = tiles(page).first();
      await tile.scrollIntoViewIfNeeded();
      const text = tile.locator('[data-tile-text]');
      // Visually hidden at rest, but read out.
      expect((await box(text)).height).toBeLessThanOrEqual(1);
      await expect(text).toHaveText(/Senior marketing expertise/);
      // Clear at rest, as live's (#484).
      expect(await bg(tile)).toBe('rgba(0, 0, 0, 0)');

      await tile.hover();
      await settle(page);
      expect(await bg(tile)).toBe('rgb(115, 66, 255)');
      expect((await box(text)).height).toBeGreaterThan(1);
      expect(await colour(tile.getByRole('heading', { level: 3 }))).toBe('rgb(255, 255, 255)');
      await expect(tile.locator('[data-icon-reverse]')).toHaveAttribute('src', /_Icon_Reverse\.svg$/);
      expect(await tile.locator('[data-icon-reverse]').evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
      await expect(tile.locator('[data-tile-dots]')).toBeVisible();
    });
  }

  test('keyboard focus shows the same as hover (R2)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/services/marketing-engine/');
    const tile = tiles(page).first();
    await tile.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(tile).toBeFocused();
    await settle(page);
    expect(await bg(tile)).toBe('rgb(115, 66, 255)');
    expect((await box(tile.locator('[data-tile-text]'))).height).toBeGreaterThan(1);
  });

  test('on phones a hovered tile clamps its text to two lines', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/services/marketing-engine/');
    const tile = tiles(page).first();
    await tile.scrollIntoViewIfNeeded();
    await tile.hover();
    await settle(page);
    // The clamp itself, not its height in px (ADR-0015 decision 9).
    expect(await tile.locator('[data-tile-text]').evaluate((e) => getComputedStyle(e).webkitLineClamp)).toBe('2');
  });
});

test.describe('"How we work" button (Pillar pages)', () => {
  const button = (page: Page) => page.locator('[data-component="section-points"]').getByRole('link', { name: /Book a Marketing Exploratory Assessment/ });

  test('on phones it sits between the quote mark and the quote, in reading and Tab order', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/services/marketing-engine/');
    await expect(button(page)).toHaveCount(1);
    const quote = page.locator('[data-component="quote-line"]');
    const mark = await box(quote.locator('svg').first());
    const link = await box(button(page));
    const text = await box(quote.locator('blockquote'));
    expect(mark.y).toBeLessThan(link.y);
    expect(link.y).toBeLessThan(text.y);
    // DOM order matches: the button comes before the quote.
    expect(await quote.evaluate((q) => !!(q.querySelector('a')!.compareDocumentPosition(q.querySelector('blockquote')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  });

  test('from 1024px it sits under the quote', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/services/marketing-engine/');
    await expect(button(page)).toHaveCount(1);
    const text = await box(page.locator('[data-component="quote-line"] blockquote'));
    expect((await box(button(page))).y).toBeGreaterThan(text.y + text.height);
  });
});

test('What We Do: Our Group Brands has its text under the heading at every width', async ({ page }) => {
  // The band is a scroll-reveal Section: on a slow load it can still be
  // sliding into its hidden place when the page has loaded, so two separate
  // reads could disagree (#556). Reduced motion keeps it still, and one
  // evaluate reads both boxes from the same frame.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/what-we-do/');
    const band = page.locator('[data-component="section-brands"]');
    await expect(band.getByRole('heading', { level: 2, name: 'Our Group Brands' })).toHaveCount(1);
    const { heading, text } = await band.evaluate((b) => {
      const p = [...b.querySelectorAll('p')].find((e) => e.textContent?.includes('Discover the brands that strengthen our network.'))!;
      return { heading: b.querySelector('h2')!.getBoundingClientRect().toJSON(), text: p.getBoundingClientRect().toJSON() };
    });
    expect(text.x).toBe(heading.x);
    expect(text.y).toBeGreaterThanOrEqual(heading.y + heading.height);
  }
});

test('a dark related Blog Post card turns white when hovered, as live', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/flex-index-flexible-workforce-planning/');
  const card = page.locator('[data-component="blog-post-card"]').first();
  await card.scrollIntoViewIfNeeded();
  const arrow = card.locator('[aria-hidden="true"]').filter({ has: page.locator('svg') }).first();
  expect(await bg(arrow)).toBe('rgba(217, 219, 222, 0.1)');
  await card.hover();
  await settle(page);
  expect(await bg(card)).toBe('rgb(255, 255, 255)');
  expect(await colour(card.getByRole('heading'))).toBe('rgb(61, 69, 77)');
  expect(await bg(arrow)).toBe('rgba(217, 219, 222, 0.3)');
});

test.describe('Podcast cards', () => {
  test('a hovered card takes live’s fill', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/insights/podcasts/');
    const card = page.locator('[data-component="podcast-card"]').first();
    await card.hover();
    await settle(page);
    expect(await bg(card)).toBe('rgb(24, 37, 46)');
  });

  test('"Read more" grows the clamped description in place, by keyboard too', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/insights/podcasts/');
    const card = page.locator('[data-component="podcast-card"]').first();
    const description = card.locator('[data-description]');
    // The episodes are a scroll-reveal Section (global.css): while it rises
    // into place, the card and its text move between two reads, which read
    // the text 248.18px below the card's top instead of 250 (#817). So bring
    // it into view, let it finish rising, and read both boxes in one frame.
    await card.scrollIntoViewIfNeeded();
    await expect(page.locator('main > *').filter({ has: card })).toHaveAttribute('data-in-view', '');
    await settle(page);
    const clamped = (await box(description)).height;
    // Positions relative to the card, since focusing may scroll the page.
    const top = () =>
      card.evaluate((c) => c.querySelector('[data-description]')!.getBoundingClientRect().top - c.getBoundingClientRect().top);
    const before = await top();
    await card.locator('summary').focus();
    await page.keyboard.press('Enter');
    await settle(page);
    const after = await box(description);
    expect(await top()).toBe(before);
    expect(after.height).toBeGreaterThan(clamped);
    // The control stays under the text it grows.
    expect((await box(card.locator('summary'))).y).toBeGreaterThan(after.y + after.height);
  });
});
