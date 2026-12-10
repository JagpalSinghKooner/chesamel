import { expect, test } from '@playwright/test';

// #1145: Systango's breadcrumb ends on "Systango Partnership", as live's,
// while its hero title stays "Chesamel x Systango".
// `scripts/measure-live/text.mjs /systango-partnership/` on live, 9 Dec 2026,
// printed `H1: Chesamel x Systango`, then the trail `A (https://chesamel.com): Home`
// and `P: Systango Partnership`.
test('/systango-partnership/ shows "Systango Partnership" in its breadcrumb and "Chesamel x Systango" as its h1', async ({ page }) => {
  await page.goto('/systango-partnership/');
  await expect(page.locator('h1')).toHaveText('Chesamel x Systango');
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' }).first();
  await expect(trail.locator('[aria-current="page"]')).toHaveText('Systango Partnership');
});
