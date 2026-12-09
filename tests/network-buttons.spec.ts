import { expect, test } from '@playwright/test';

// #1032: Our Network's buttons read live's words and links. `node
// scripts/measure-live/text.mjs /who-we-are/network/` on live, 8 Dec 2026,
// printed `H2: Digital Transformation Partnership` then
// `A (https://chesamel.com/systango-partnership/): Learn more`, and
// `H2: Our Partner Brands` then `A (https://chesamel.com/contact/): Partner with us`.
test.describe('/who-we-are/network/ buttons', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/who-we-are/network/');
  });

  test('Digital Transformation Partnership has one button, "Learn more"', async ({ page }) => {
    const band = page.getByRole('region', { name: 'Digital Transformation Partnership' });
    // Its paragraph's "Systango" link (#1033) isn't a button.
    const links = band.locator(':not(p) > a');
    await expect(links).toHaveCount(1);
    await expect(links.first()).toHaveAccessibleName(/^Learn more/);
    await expect(links.first()).toHaveAttribute('href', '/systango-partnership/');
    await expect(band.getByText('Chesamel x Systango')).toHaveCount(0);
    await expect(band.getByText('Visit Systango')).toHaveCount(0);
  });

  test('Our Partner Brands has a "Partner with us" button to /contact/', async ({ page }) => {
    const band = page.getByRole('region', { name: 'Our Partner Brands' });
    const link = band.getByRole('link', { name: /^Partner with us/ });
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('href', '/contact/');
  });
});
