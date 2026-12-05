import { expect, test } from '@playwright/test';

// A detail page's side column headings ("/ about the job") copy live's (#383).
// Live's values, from `node scripts/measure-live/measure.mjs
// /careers/account-director/ /case-studies/business-intelligence-in-finance/`
// on 4 Dec 2026: 18.15px/27.22px on phones, 20px/30px at 1440px, weight 500,
// rgb(20 31 38), on both pages.
const widths = [
  { width: 1440, size: 20, lineHeight: 30 },
  { width: 390, size: 18.15, lineHeight: 27.22 },
];
const pages = [
  { path: '/careers/account-director/', ids: ['about-the-job', 'get-started'] },
  { path: '/case-studies/business-intelligence-in-finance/', ids: ['services-provided'] },
];

for (const { width, size, lineHeight } of widths) {
  for (const { path, ids } of pages) {
    test(`side column headings on ${path} are live's at ${width}px (#383)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      for (const id of ids) {
        const style = await page.locator(`#${id}`).evaluate((el) => {
          const s = getComputedStyle(el);
          return { size: parseFloat(s.fontSize), lineHeight: parseFloat(s.lineHeight), weight: s.fontWeight, color: s.color };
        });
        expect(style.size).toBeCloseTo(size, 1);
        expect(style.lineHeight).toBeCloseTo(lineHeight, 1);
        expect(style.weight).toBe('500');
        expect(style.color).toBe('rgb(20, 31, 38)');
      }
    });
  }
}
