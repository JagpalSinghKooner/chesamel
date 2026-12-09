import { expect, test } from '@playwright/test';

// #1107: the Join us text reads live's curly apostrophe. `text.mjs
// /who-we-are/network/ /who-we-are/` on live, 9 Dec 2026, printed on both
// `P: Looking for your next opportunity? We’re always looking for talented people to join our expert collective.`
const TEXT =
  'Looking for your next opportunity? We’re always looking for talented people to join our expert collective.';

for (const path of ['/who-we-are/network/', '/who-we-are/']) {
  test(`${path} Join us text reads live's "We’re"`, async ({ page }) => {
    await page.goto(path);
    const main = page.locator('main');
    await expect(main.getByText(TEXT, { exact: true })).toHaveCount(1);
    await expect(main.getByText("We're always looking for talented people to join")).toHaveCount(0);
  });
}
