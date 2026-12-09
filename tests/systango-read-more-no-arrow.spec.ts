import { expect, test } from '@playwright/test';

// #1064: Systango's intro "Read more" button shows no ↗ arrow, as live's
// (`shots.mjs /systango-partnership/` on live, 9 Dec 2026:
// systango-partnership_1440_0.png shows "Read more" alone), while the page's
// other buttons keep theirs, as live's "Let’s chat" and "Learn More" do
// (systango-partnership_1440_1.png).
test('/systango-partnership/ "Read more" has no arrow; its other buttons keep theirs', async ({ page }) => {
  await page.goto('/systango-partnership/');
  const readMore = page
    .getByRole('region', { name: 'A Strategic Partnership for True Transformation' })
    .getByRole('link', { name: 'Read more', exact: true });
  await expect(readMore).toHaveCount(1);
  await expect(readMore).not.toContainText('↗');
  await expect(readMore).toHaveText('Read more');

  for (const name of ['Let’s chat', 'Learn More']) {
    await expect(page.locator('main').getByRole('link', { name, exact: true })).toContainText('↗');
  }
});
