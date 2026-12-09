import { test, expect } from '@playwright/test';

// #1079: the homepage's three step tags read word for word as live's.
// `node scripts/measure-live/text.mjs /` on 9 Dec 2026 printed
// "P: / change", "P: / innovate" and "P: /improve": the third has no space.
test('the homepage step tags read as live’s, the third with no space', async ({ page }) => {
  await page.goto('/');
  const tags = page.locator('section[aria-labelledby="holding-back"] [data-component="home-step"] > p:not([data-step-text])');
  await expect(tags).toHaveText(['/ change', '/ innovate', '/improve']);
});
