import { expect, test } from '@playwright/test';

// An open role's hero chips take live's weight and phone size (#340); the
// Careers cards' chips keep live's own, semibold 16px at every width. Live's
// values, from `node scripts/measure-live/measure.mjs /careers/account-director/
// /careers/` on 4 Dec 2026: the hero's "Hybrid" 16px/16px w500 at 1440 and
// 14.6059px/14.6059px w500 at 390; the cards' 16px/16px w600 at both.
const widths = [
  { width: 1440, hero: '16px' },
  { width: 390, hero: '14.6059px' },
];

for (const { width, hero } of widths) {
  test(`an open role's hero chips measure as live at ${width}px (#340)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');
    const chip = page.locator('[data-component="insight-hero"] [data-meta] li li').filter({ hasText: 'Hybrid' });
    const style = await chip.evaluate((el) => {
      const s = getComputedStyle(el);
      return { size: s.fontSize, lineHeight: s.lineHeight, weight: s.fontWeight, padding: s.padding };
    });
    expect(style).toEqual({ size: hero, lineHeight: hero, weight: '500', padding: '16px 22px' });
  });

  test(`a Careers card's chips stay semibold 16px at ${width}px (#340)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/');
    const chip = page.locator('[data-chip="card"]').first();
    expect(await chip.evaluate((el) => getComputedStyle(el).fontSize)).toBe('16px');
    expect(await chip.evaluate((el) => getComputedStyle(el).fontWeight)).toBe('600');
  });
}
