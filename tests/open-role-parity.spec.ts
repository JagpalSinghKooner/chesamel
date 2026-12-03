import { expect, test } from '@playwright/test';

// An open role's page takes live's title, meta row and description headings
// (#231). Live's values, from `node scripts/measure-live/measure.mjs
// /careers/account-director/` and `colours.mjs` on 3 Dec 2026.
const widths = [
  { width: 1440, title: '52px', heading: '52px', meta: '16px' },
  { width: 390, title: '44.583px', heading: '44.583px', meta: '14.6059px' },
];

for (const { width, title, heading, meta } of widths) {
  test(`an open role's hero and description headings measure as live at ${width}px (#231)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');
    const style = (selector: string, property: string) =>
      page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);

    const h1 = 'h1';
    expect(await style(h1, 'font-size')).toBe(title);
    expect(await style(h1, 'font-weight')).toBe('600');
    expect(await style(h1, 'color')).toBe('rgb(0, 0, 0)');

    const metaItem = '[data-component="insight-hero"] [data-meta] > li:has(svg)';
    expect(await style(metaItem, 'font-size')).toBe(meta);
    expect(await style(metaItem, 'color')).toBe('rgb(61, 69, 77)');
    expect(await style(`${metaItem} svg`, 'color')).toBe('rgb(115, 66, 255)');

    const h2 = page.locator('.role-body h2').filter({ hasText: 'About Chesamel' });
    expect(await h2.evaluate((el) => getComputedStyle(el).fontSize)).toBe(heading);
    expect(await h2.evaluate((el) => getComputedStyle(el).fontWeight)).toBe('500');
  });
}

test('an Insight hero keeps its own title and meta row (#231)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/flex-index-flexible-workforce-planning/');
  const h1 = page.locator('h1');
  expect(await h1.evaluate((el) => getComputedStyle(el).fontSize)).toBe('51.84px');
  expect(await h1.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(61, 69, 77)');
});
