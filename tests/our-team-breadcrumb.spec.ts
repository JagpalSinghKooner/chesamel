import { expect, test } from '@playwright/test';

// #1119: Our Team's breadcrumb ends on "Our team", as live's, while its hero
// title stays "Our Team". `scripts/measure-live/text.mjs /who-we-are/our-team/`
// on live, 9 Dec 2026, printed `H1: Our Team`, then the trail `A: Home`,
// `A (https://chesamel.com/who-we-are/): Who we are` and `P: Our team`.
test('/who-we-are/our-team/ shows "Our team" in its breadcrumb and "Our Team" as its h1', async ({ page }) => {
  await page.goto('/who-we-are/our-team/');
  await expect(page.locator('h1')).toHaveText('Our Team');
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' }).first();
  await expect(trail.locator('[aria-current="page"]')).toHaveText('Our team');
});
