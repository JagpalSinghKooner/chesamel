import { expect, test } from '@playwright/test';

// A detail page's side column headings ("/ about the job") copy live's (#383).
// Live's, from `node scripts/measure-live/measure.mjs
// /careers/account-director/ /case-studies/business-intelligence-in-finance/`
// on 4 Dec 2026: weight 500, rgb(20 31 38), on both pages, on phones and at
// 1440px.
const pages = [
  { path: '/careers/account-director/', ids: ['about-the-job', 'get-started'] },
  { path: '/case-studies/business-intelligence-in-finance/', ids: ['services-provided'] },
];

for (const width of [1440, 390]) {
  for (const { path, ids } of pages) {
    test(`side column headings on ${path} are live's at ${width}px (#383)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      for (const id of ids) {
        const style = await page.locator(`#${id}`).evaluate((el) => {
          const s = getComputedStyle(el);
          return { weight: s.fontWeight, color: s.color };
        });
        expect(style.weight).toBe('500');
        expect(style.color).toBe('rgb(20, 31, 38)');
      }
    });
  }
}
