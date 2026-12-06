import { test, expect } from '@playwright/test';

// From 1024px to 1149px the header's section labels and the nav's start are
// live's (ticket 404). Live, measured with
// `node scripts/measure-live/measure.mjs --widths=1024,1100,1149,1280 /what-we-do/`
// on 6 Dec 2026: `all-menu-items … x 180 w 489 … widths 119,120,90,160` at
// 1024px, `x 194` at 1100px, `x 202` at 1149px, the labels `15px/28px`; from
// 1280px `x 317 w 585 … widths 143,144,112,186`, the labels `16px/24px`
// (ours starts the nav at the panel's link grid from xl, #87). Live steps
// again at 1150px, which has no Tailwind breakpoint (a follow-up of 404).
const cases = [
  { width: 1024, x: 180, widths: [119, 120, 90, 160], font: '15px', line: '28px' },
  { width: 1100, x: 194, widths: [119, 120, 90, 160], font: '15px', line: '28px' },
  { width: 1149, x: 202, widths: [119, 120, 90, 160], font: '15px', line: '28px' },
  { width: 1280, x: 302, widths: [143, 144, 112, 186], font: '16px', line: '24px' },
];

for (const path of ['/what-we-do/', '/contact/', '/']) {
  for (const c of cases) {
    test(`${path} header nav starts at x ${c.x} with ${c.font}/${c.line} labels at ${c.width}px`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: c.width, height: 900 });
      await page.goto(path);
      const labels = page.locator('[data-header] nav[aria-label="Main"] button[data-nav-toggle]:visible');
      // Every box from one frame.
      const boxes = await labels.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: Math.round(r.left), w: Math.round(r.width) })));
      expect(boxes.map((b) => b.w)).toEqual(c.widths);
      expect(boxes[0].x).toBe(c.x);
      for (const label of await labels.all()) {
        await expect(label).toHaveCSS('font-size', c.font);
        await expect(label).toHaveCSS('line-height', c.line);
      }
    });
  }
}
