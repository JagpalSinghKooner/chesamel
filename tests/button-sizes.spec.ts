// Ticket 229: live's button sizes, an open role's hero, the date line and the
// Blog Post card with no picture, each as measured on live chesamel.com
// (scripts/measure-live/measure.mjs, 3 Dec 2026).
import { expect, test, type Locator } from '@playwright/test';

// Font sizes to 2 decimals: rem sizes come out as 18.1456px or 14.6059px.
const box = (l: Locator) =>
  l.evaluate((e) => {
    const s = getComputedStyle(e);
    const px = (v: string) => `${Math.round(parseFloat(v) * 100) / 100}px`;
    return { height: e.getBoundingClientRect().height, size: px(s.fontSize), leading: px(s.lineHeight), padding: `${s.paddingTop} ${s.paddingRight}`, border: s.borderTopWidth };
  });

// Live's button text: 20px from 1024px, 18.1456px on phones; 16px and 14.6059px for "Apply for this role".
const widths = [
  { width: 1440, text: '20px', compact: '16px' },
  { width: 390, text: '18.15px', compact: '14.61px' },
];

for (const { width, text, compact } of widths) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('content buttons are live’s 56px, filled and bordered', async ({ page }) => {
      const cases = [
        { path: '/culture/', name: /^Get in touch/, padding: '18px 19px', border: '0px' },
        { path: '/culture/', name: /^View all Vacancies/, padding: '17px 18px', border: '1px' },
        { path: '/what-we-do/', name: /^Talk to Chesamel/, padding: '17px 18px', border: '1px' },
        { path: '/careers/', name: /^Get in touch/, padding: '18px 19px', border: '0px' },
      ];
      for (const c of cases) {
        await page.goto(c.path);
        const link = page.locator('main a[data-slot="button"]', { hasText: c.name }).first();
        expect(await box(link), `${c.path} ${c.name}`).toEqual({ height: 56, size: text, leading: text, padding: c.padding, border: c.border });
      }
    });

    test('an open role’s Apply button is 56px tall with the smaller text', async ({ page }) => {
      await page.goto('/careers/account-director/');
      const apply = page.getByRole('link', { name: /^Apply for this role/ });
      expect(await box(apply)).toEqual({ height: 56, size: compact, leading: compact, padding: '18px 19px', border: '0px' });
    });
  });
}

test('an open role’s hero and headings are live’s', async ({ page }) => {
  for (const { width, title, row, heading } of [
    { width: 1440, title: '52px', row: '16px', heading: '52px' },
    { width: 390, title: '44.5831px', row: '14.6059px', heading: '44.5831px' },
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');
    const hero = page.locator('[data-component="insight-hero"]');
    const h1 = await hero.getByRole('heading', { level: 1 }).evaluate((e) => {
      const s = getComputedStyle(e);
      return { size: s.fontSize, weight: s.fontWeight, colour: s.color };
    });
    expect(parseFloat(h1.size), `title at ${width}`).toBeCloseTo(parseFloat(title), 2);
    expect([h1.weight, h1.colour]).toEqual(['600', 'rgb(0, 0, 0)']);
    const place = hero.locator('[data-meta] > li', { hasText: 'London, UK' });
    const [size, colour] = await place.evaluate((e) => [getComputedStyle(e).fontSize, getComputedStyle(e).color]);
    expect(parseFloat(size), `row at ${width}`).toBeCloseTo(parseFloat(row), 2);
    expect(colour).toBe('rgb(61, 69, 77)');
    expect(await place.locator('svg').evaluate((e) => getComputedStyle(e).color)).toBe('rgb(115, 66, 255)');
    const h2 = await page.locator('.role-body h2', { hasText: 'About Chesamel' }).evaluate((e) => {
      const s = getComputedStyle(e);
      return { size: s.fontSize, rest: [s.fontWeight, s.marginTop, s.marginBottom] };
    });
    expect(parseFloat(h2.size), `headings at ${width}`).toBeCloseTo(parseFloat(heading), 2);
    expect(h2.rest).toEqual(['500', '30px', '30px']);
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
      const [width, height] = await space.evaluate((e) => [e.getBoundingClientRect().width, e.getBoundingClientRect().height]);
      expect(height).toBeCloseTo((width * 37) / 80, 0);
      await expect(space.locator('*')).toHaveCount(0);
      expect(await space.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
      return;
    }
  }
  throw new Error('the card was not found on any Blog listing page');
});
