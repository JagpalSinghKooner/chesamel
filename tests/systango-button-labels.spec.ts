import { expect, test } from '@playwright/test';

// #830: Systango's two band buttons read live's words. `text.mjs
// /systango-partnership/` on live, 7 Dec 2026, printed
// `H2: Ready to Transform Your Business?` … `A (https://chesamel.com/contact/): Let’s chat`
// (curly apostrophe, lower-case "chat") and
// `H2: About Systango` … `A (https://www.systango.com/): Learn More`.
// The closing call to action's "Let’s Chat" further down is a different button.
test.describe('/systango-partnership/ band buttons', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/systango-partnership/');
  });

  test('"Ready to Transform" button reads "Let’s chat"', async ({ page }) => {
    const band = page.getByRole('region', { name: 'Ready to Transform Your Business?' });
    const link = band.getByRole('link', { name: 'Let’s chat', exact: true });
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('href', '/contact/');
  });

  test('"About Systango" button reads "Learn More"', async ({ page }) => {
    const band = page.getByRole('region', { name: 'About Systango' });
    const link = band.getByRole('link', { name: /^Learn More/ });
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('href', 'https://www.systango.com/');
    await expect(band.getByText('Visit Systango')).toHaveCount(0);
  });
});
