import { expect, test } from '@playwright/test';

// #598: What We Do's "Discover our approach" button reads "Let’s chat", as
// live's (curly apostrophe, lower-case "chat"). `text.mjs /what-we-do/` on
// live, 7 Dec 2026, printed `H2: Discover our approach` and then
// `A (https://chesamel.com/contact/): Let’s chat`. The closing call to
// action's "Let’s Chat" further down is a different button.
test('/what-we-do/ "Discover our approach" button reads "Let’s chat"', async ({ page }) => {
  await page.goto('/what-we-do/');
  const band = page.getByRole('region', { name: 'Discover our approach' });
  const link = band.getByRole('link', { name: 'Let’s chat', exact: true });
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute('href', '/contact/');
});
