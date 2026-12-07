import { expect, test } from '@playwright/test';

// #582: What We Do's breadcrumb reads "What we do", as live's, while its hero
// title stays "What We Do". `text.mjs` on live, 7 Dec 2026, printed
// `H1: What We Do` and, under it, `P: What we do` (the breadcrumb's current
// page) for /what-we-do/. A Pillar's breadcrumb still names its parent
// "What We Do", as live's (`P: What We Do`, a link to /what-we-do/, on
// /services/marketing-engine/).
test('/what-we-do/ shows "What we do" in its breadcrumb and "What We Do" as its h1', async ({ page }) => {
  await page.goto('/what-we-do/');
  await expect(page.locator('h1')).toHaveText('What We Do');
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' }).first();
  await expect(trail.locator('[aria-current="page"]')).toHaveText('What we do');
});

test('a Pillar\'s breadcrumb still names its parent "What We Do"', async ({ page }) => {
  await page.goto('/services/marketing-engine/');
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' }).first();
  await expect(trail.getByRole('link', { name: 'What We Do', exact: true })).toHaveAttribute('href', '/what-we-do/');
});
