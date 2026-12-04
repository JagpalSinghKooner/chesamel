import { expect, test } from '@playwright/test';

// The breadcrumb strip copies live's: 68px tall, 18px/28px semibold text, at
// every width (#357, measured with `scripts/measure-live/measure.mjs`).
for (const width of [1440, 390]) {
  for (const path of ['/insights/our-work/', '/careers/account-director/']) {
    test(`at ${width}px ${path}'s breadcrumb strip is 68px tall with 18px semibold text`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const strip = page.locator('[data-breadcrumb]').first();
      const height = await strip.evaluate((e) => e.getBoundingClientRect().height);
      expect(height).toBeCloseTo(68, 1);
      for (const step of await strip.locator('li:not([aria-hidden])').all()) {
        await expect(step).toHaveCSS('font-size', '18px');
        await expect(step).toHaveCSS('line-height', '28px');
        await expect(step).toHaveCSS('font-weight', '600');
      }
      await expect(strip.locator('[aria-current="page"]')).toHaveCSS('font-weight', '600');
    });
  }
}
