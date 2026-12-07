import { expect, test } from '@playwright/test';

// An open role's hero chips take live's weight (#340); the Careers cards'
// chips keep live's own, semibold, at every width. Live's values, from `node
// scripts/measure-live/measure.mjs /careers/account-director/ /careers/` on
// 4 Dec 2026: the hero's "Hybrid" w500, the cards' w600. Their sizes follow
// Tailwind's steps (ADR-0015), so aren't checked.
for (const width of [1440, 390]) {
  test(`an open role's hero chips take live's weight at ${width}px (#340)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');
    const chip = page.locator('[data-component="insight-hero"] [data-meta] li li').filter({ hasText: 'Hybrid' });
    await expect(chip).toHaveCSS('font-weight', '500');
  });

  test(`a Careers card's chips stay semibold at ${width}px (#340)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/');
    await expect(page.locator('[data-chip="card"]').first()).toHaveCSS('font-weight', '600');
  });
}
