import { expect, test } from '@playwright/test';

// #1154: the Podcasts listing's "Feature on our podcast" band reads live's curly apostrophes.
// `text.mjs /insights/podcasts/` on live, 9 Dec 2026, printed
// `P: Want to share your story, some business advice, or talk about a topic you’re an expert in? We’re always looking for new guests.`
const TEXT =
  'Want to share your story, some business advice, or talk about a topic you’re an expert in? We’re always looking for new guests.';

test(`/insights/podcasts/ guest band reads live's "you’re" and "We’re"`, async ({ page }) => {
  await page.goto('/insights/podcasts/');
  const main = page.locator('main');
  await expect(main.getByText(TEXT, { exact: true })).toHaveCount(1);
  await expect(main.getByText("you're an expert in? We're always")).toHaveCount(0);
});
