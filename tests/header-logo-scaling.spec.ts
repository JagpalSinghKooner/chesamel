import { test, expect } from '@playwright/test';

// From 1024px the header logo grows with the window as live's does, and the
// header is live's 107px tall below 1280px (ticket 381). Live, measured with
// `node scripts/measure-live/measure.mjs --widths=1024,1100,1280,1300,1366,1440 /what-we-do/`
// on 4 Dec 2026: the logo `101x29`, `109x32`, `144x42`, `147x43`, `155x45`,
// `160x46`; the header `h 107` at 1024 and 1100px, `h 103` from 1280px. Live
// changes at 1248px; ours at Tailwind's xl, 1280px (R4).
const cases = [
  { width: 1024, w: 101, header: 107 },
  { width: 1100, w: 109, header: 107 },
  { width: 1279, w: 127, header: 107 },
  { width: 1280, w: 144, header: 103 },
  { width: 1300, w: 147, header: 103 },
  { width: 1366, w: 155, header: 103 },
  { width: 1440, w: 160, header: 103 },
  { width: 1920, w: 160, header: 103 },
];

for (const path of ['/what-we-do/', '/contact/', '/']) {
  for (const c of cases) {
    test(`${path} header logo is ${c.w}px wide in a ${c.header}px header at ${c.width}px`, async ({ page }) => {
      await page.setViewportSize({ width: c.width, height: 900 });
      await page.goto(path);
      const logo = await page.locator('[data-header] a[aria-label="Chesamel home"] svg:visible').boundingBox();
      const header = await page.locator('[data-header]').boundingBox();
      expect(Math.abs(logo!.width - c.w)).toBeLessThanOrEqual(1);
      // Live's logo keeps its 162 by 47 proportions.
      expect(Math.abs(logo!.height - (c.w * 47) / 162)).toBeLessThanOrEqual(1);
      expect(header!.height).toBe(c.header);
      // Centred in the row above the 1px rule, as live's (`img 51,38 101x29` in a 107px header).
      expect(Math.abs(logo!.y + logo!.height / 2 - (c.header - 1) / 2)).toBeLessThanOrEqual(1);
    });
  }
}

test('a page hero starts 200px down the page whatever the header height, as live\'s', async ({ page }) => {
  for (const width of [1024, 1100, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/what-we-do/');
    const band = await page.locator('main section').first().boundingBox();
    const heading = await page.locator('main h1').boundingBox();
    expect(band!.y).toBe(width < 1280 ? 107 : 103);
    // Live's 200px (`measure.mjs /what-we-do/` printed the h1 at `y 200` at 1248 and 1440px).
    expect(Math.round(heading!.y)).toBe(200);
  }
});
