import { expect, test } from '@playwright/test';

// The breadcrumb strip has no rule under it, as live's `seoworks-breadcrumbs`
// section has none (`node scripts/measure-live/colours.mjs /insights/our-work/`
// lists no border on it), and stays live's 68px tall (#370).
for (const width of [1440, 390]) {
  for (const path of ['/insights/our-work/', '/careers/account-director/']) {
    test(`at ${width}px ${path}'s breadcrumb strip has no border and is 68px tall`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const strip = page.locator('[data-breadcrumb]').first();
      for (const side of ['top', 'right', 'bottom', 'left']) {
        await expect(strip).toHaveCSS(`border-${side}-width`, '0px');
      }
      const height = await strip.evaluate((e) => e.getBoundingClientRect().height);
      expect(height).toBeCloseTo(68, 1);
    });
  }
}
