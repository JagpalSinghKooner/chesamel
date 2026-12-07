// Ticket 843: the Podcast listing's "Latest episodes" heading, on its dark
// band, is live's off-white rgb(245 245 245), not white (`measure.mjs
// /insights/podcasts/`: h2 "Latest episodes" 245,245,245 on live, #774).
// Its eyebrow and the episodes keep their colours. Colours only: sizes
// follow ADR-0015.
import { expect, test } from '@playwright/test';

test('/insights/podcasts/ "Latest episodes" is live’s off-white', async ({ page }) => {
  await page.goto('/insights/podcasts/');
  await expect(page.getByRole('heading', { level: 2, name: 'Latest episodes', exact: true })).toHaveCSS('color', 'rgb(245, 245, 245)');
});

test('a later Podcast page’s "Latest episodes" is off-white too', async ({ page }) => {
  await page.goto('/insights/podcasts/page/2/');
  await expect(page.getByRole('heading', { level: 2, name: 'Latest episodes', exact: true })).toHaveCSS('color', 'rgb(245, 245, 245)');
});
