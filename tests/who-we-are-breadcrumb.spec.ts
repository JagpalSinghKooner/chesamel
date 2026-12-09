import { expect, test } from '@playwright/test';

// #1109: the breadcrumb names Who We Are "Who we are", as live's, while its
// hero title stays "Who We Are". `scripts/measure-live/text.mjs` on live, 9 Dec
// 2026, printed `A (https://chesamel.com/who-we-are/): Who we are` under the
// h1 of /who-we-are/network/ and /who-we-are/our-team/, and `P: Who we are`
// (the current page) under `H1: Who We Are` on /who-we-are/.
for (const path of ['/who-we-are/network/', '/who-we-are/our-team/']) {
  test(`${path}'s breadcrumb links to Who We Are as "Who we are"`, async ({ page }) => {
    await page.goto(path);
    const trail = page.getByRole('navigation', { name: 'Breadcrumb' }).first();
    await expect(trail.getByRole('link', { name: 'Who we are', exact: true })).toHaveAttribute('href', '/who-we-are/');
    await expect(trail.getByRole('link', { name: 'Who We Are', exact: true })).toHaveCount(0);
  });
}

test('/who-we-are/ shows "Who we are" in its breadcrumb and "Who We Are" as its h1', async ({ page }) => {
  await page.goto('/who-we-are/');
  await expect(page.locator('h1')).toHaveText('Who We Are');
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' }).first();
  await expect(trail.locator('[aria-current="page"]')).toHaveText('Who we are');
});
