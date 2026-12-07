import { test, expect } from '@playwright/test';

// From 1024px the header logo keeps live's 162 by 47 proportions and sits
// centred in the header, at every width either side of the header's change at
// Tailwind's xl, 1280px (ticket 381, R4). Sizes follow Tailwind's steps
// (ADR-0015), so none is checked here.
const widths = [1024, 1100, 1279, 1280, 1300, 1366, 1440, 1920];

for (const path of ['/what-we-do/', '/contact/', '/']) {
  for (const width of widths) {
    test(`${path} header logo keeps live's proportions, centred in the header, at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const logo = await page.locator('[data-header] a[aria-label="Chesamel home"] svg:visible').boundingBox();
      const header = await page.locator('[data-header]').boundingBox();
      // Live's logo keeps its 162 by 47 proportions.
      expect(Math.abs(logo!.height - (logo!.width * 47) / 162)).toBeLessThanOrEqual(1);
      // Centred in the header's row, as live's.
      expect(Math.abs(logo!.y + logo!.height / 2 - (header!.y + header!.height / 2))).toBeLessThanOrEqual(2);
    });
  }
}

test('a page hero starts straight under the header whatever its height, as live\'s', async ({ page }) => {
  for (const width of [1024, 1100, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/what-we-do/');
    const header = await page.locator('[data-header]').boundingBox();
    const band = await page.locator('main section').first().boundingBox();
    expect(Math.abs(band!.y - (header!.y + header!.height))).toBeLessThanOrEqual(1);
  }
});
