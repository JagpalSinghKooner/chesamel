import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// The breadcrumb strip's colours (#369): its links keep Body rgb(60 70 77),
// since live's grey rgb(127 132 140) fails AA on white (R2); its current page
// copies live's dark rgb(20 31 38) through the `breadcrumb-current` role.
// Reduced motion keeps the scroll reveal off (Base.astro adds no `motion`
// class), so axe never samples the strip mid-fade
// (docs/agents/hiccups/2026-12-04-369-breadcrumb-axe-mid-reveal.md).
for (const width of [1440, 390]) {
  for (const path of ['/insights/our-work/', '/careers/account-director/']) {
    test(`at ${width}px ${path}'s breadcrumb links are Body and its current page is live's dark`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expect(page.locator('html')).not.toHaveClass(/\bmotion\b/);
      const strip = page.locator('[data-breadcrumb]').first();
      const links = strip.locator('a');
      expect(await links.count()).toBeGreaterThan(0);
      for (const link of await links.all()) {
        await expect(link).toHaveCSS('color', 'rgb(60, 70, 77)');
      }
      await expect(strip.locator('[aria-current="page"]')).toHaveCSS('color', 'rgb(20, 31, 38)');
      const results = await new AxeBuilder({ page })
        .include('[data-breadcrumb]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(results.violations).toEqual([]);
    });
  }
}
