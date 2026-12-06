import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Ticket 510 (R2): below 768px live halves the breadcrumb strip's steps,
// which fails AA on the white strip. Ours keeps live's fade at the nearest
// opacity that passes 4.5:1 for 18px semibold: 74% for the Body links and
// 61% for the current page. From 768px they stay opaque, as live's.
// Reduced motion keeps the scroll reveal off, so axe never samples mid-fade.
const cases = [
  { width: 390, link: '0.74', current: '0.61' },
  { width: 767, link: '0.74', current: '0.61' },
  { width: 768, link: '1', current: '1' },
  { width: 1440, link: '1', current: '1' },
];

for (const { width, link, current } of cases) {
  for (const path of ['/insights/our-work/', '/careers/account-director/']) {
    test(`at ${width}px ${path}'s breadcrumb steps are at ${link} and ${current} and pass AA`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expect(page.locator('html')).not.toHaveClass(/\bmotion\b/);
      const strip = page.locator('[data-breadcrumb-strip]').first();
      const links = strip.locator('li:has(> a)');
      expect(await links.count()).toBeGreaterThan(0);
      for (const item of await links.all()) {
        await expect(item).toHaveCSS('opacity', link);
      }
      await expect(strip.locator('li:has(> [aria-current="page"])')).toHaveCSS('opacity', current);
      const results = await new AxeBuilder({ page })
        .include('[data-breadcrumb]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(results.violations).toEqual([]);
    });
  }
}
