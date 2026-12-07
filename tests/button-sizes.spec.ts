// Ticket 229: an open role's hero, the date line and the Blog Post card with
// no picture, each as on live chesamel.com (scripts/measure-live/measure.mjs,
// 3 Dec 2026).
import { expect, test } from '@playwright/test';

test('an open role’s hero and headings are live’s', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');
    const hero = page.locator('[data-component="insight-hero"]');
    const h1 = await hero.getByRole('heading', { level: 1 }).evaluate((e) => {
      const s = getComputedStyle(e);
      return [s.fontWeight, s.color];
    });
    expect(h1, `title at ${width}`).toEqual(['600', 'rgb(0, 0, 0)']);
    const place = hero.locator('[data-meta] > li', { hasText: 'London, UK' });
    const colour = await place.evaluate((e) => getComputedStyle(e).color);
    expect(colour, `row at ${width}`).toBe('rgb(61, 69, 77)');
    expect(await place.locator('svg').evaluate((e) => getComputedStyle(e).color)).toBe('rgb(115, 66, 255)');
    const weight = await page.locator('[data-role-body] h2', { hasText: 'About Chesamel' }).evaluate((e) => getComputedStyle(e).fontWeight);
    expect(weight, `headings at ${width}`).toBe('500');
  }
});

test('the date line stacks below 768px and stays on one row from 768px', async ({ page }) => {
  for (const { width, row } of [
    { width: 390, row: false },
    { width: 640, row: false },
    { width: 768, row: true },
    { width: 1024, row: true },
    { width: 1440, row: true },
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/cmos-its-time-to-step-off-the-sidelines/');
    const items = page.locator('[data-component="insight-hero"] [data-meta] > li');
    const [date, time] = await Promise.all([items.nth(0).boundingBox(), items.nth(1).boundingBox()]);
    if (row) expect(Math.abs(date!.y - time!.y), `one row at ${width}`).toBeLessThan(1);
    else expect(time!.y, `stacked at ${width}`).toBeGreaterThan(date!.y + date!.height);
  }
});

test('the Blog Post with no picture keeps an empty picture space on its card, as live', async ({ page }) => {
  // Every post is in each listing page's HTML, but only that page's show:
  // find the page that shows this card.
  for (let n = 1; n <= 40; n++) {
    await page.goto(n === 1 ? '/insights/blog/' : `/insights/blog/page/${n}/`);
    const card = page.locator('[data-component="blog-post-card"][href="/what-can-programmatic-marketing-do-for-your-business/"]').filter({ visible: true });
    if (await card.count()) {
      const space = card.locator('[data-card-image]');
      await expect(space).toBeVisible();
      await expect(space.locator('*')).toHaveCount(0);
      expect(await space.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
      return;
    }
  }
  throw new Error('the card was not found on any Blog listing page');
});
