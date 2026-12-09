import { expect, test } from '@playwright/test';

// #1114: Careers' and Culture's Join us text reads live's curly apostrophe.
// `text.mjs /careers/ /culture/` on live, 9 Dec 2026, printed on both
// `P: We’re always looking for talented people who thrive within a dynamic team, and have a passion to drive positive change.`
const TEXT =
  'We’re always looking for talented people who thrive within a dynamic team, and have a passion to drive positive change.';

for (const path of ['/careers/', '/culture/']) {
  test(`${path} Join us text reads live's "We’re"`, async ({ page }) => {
    await page.goto(path);
    const main = page.locator('main');
    await expect(main.getByText(TEXT, { exact: true })).toHaveCount(1);
    await expect(main.getByText("We're always looking for talented people who thrive")).toHaveCount(0);
  });
}
