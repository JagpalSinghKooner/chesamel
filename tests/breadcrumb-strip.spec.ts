import { expect, test } from '@playwright/test';

// The breadcrumb strip's text is semibold, as live's, at every width (#357).
for (const width of [1440, 390]) {
  for (const path of ['/insights/our-work/', '/careers/account-director/']) {
    test(`at ${width}px ${path}'s breadcrumb strip text is semibold`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const strip = page.locator('[data-breadcrumb]').first();
      for (const step of await strip.locator('li:not([aria-hidden])').all()) {
        await expect(step).toHaveCSS('font-weight', '600');
      }
      await expect(strip.locator('[aria-current="page"]')).toHaveCSS('font-weight', '600');
    });
  }
}
