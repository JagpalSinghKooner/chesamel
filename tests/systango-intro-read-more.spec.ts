import { expect, test } from '@playwright/test';

// #897: Systango's intro button reads live's words. `text.mjs
// /systango-partnership/` on live, 8 Dec 2026, printed
// `A (https://chesamel.com/news/chesamel-and-systango-announce-strategic-partnership-to-deliver-human-first-digital-transformation-at-speed-and-scale/): Read more`.
test('/systango-partnership/ intro button reads "Read more"', async ({ page }) => {
  await page.goto('/systango-partnership/');
  const band = page.getByRole('region', { name: 'A Strategic Partnership for True Transformation' });
  const link = band.getByRole('link', { name: 'Read more', exact: true });
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute(
    'href',
    '/news/chesamel-and-systango-announce-strategic-partnership-to-deliver-human-first-digital-transformation-at-speed-and-scale/',
  );
  await expect(page.getByText('Read the announcement')).toHaveCount(0);
});
