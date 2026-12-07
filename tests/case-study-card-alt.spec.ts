import { test, expect, type Locator } from '@playwright/test';

// Case Study card images carry the Case Study's own alt text, as live's do
// (#802), and stay empty where live's are. Live's alts, in live's card order,
// from `node scripts/measure-live/text.mjs /our-work/
// /case-studies/business-intelligence-in-finance/` (7 Dec 2026).
const cardImages = (scope: Locator) => scope.locator('[data-component="case-study-card"]:visible img');

// Alt text shows on screen only when its image fails to load, so every card
// image loading means the change is not visible.
async function expectLoaded(images: Locator) {
  for (const image of await images.all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  }
}

const altsOf = (images: Locator) => images.evaluateAll((imgs) => imgs.map((img) => img.getAttribute('alt')));

test.describe('Case Study card image alt text', () => {
  test('Our Work’s catalogue and Latest Work cards carry live’s alt text, empty where live’s is', async ({ page }) => {
    await page.goto('/insights/our-work/');
    const catalogue = cardImages(page.locator('[data-component="case-study-listing"]'));
    await expect(catalogue).toHaveCount(4);
    expect(await altsOf(catalogue)).toEqual(['Google Financial Services Series', '', '', '']);
    await expectLoaded(catalogue);

    const latest = page.locator('[data-component="case-study-slider"] [data-component="case-study-card"] img');
    await expect(latest).toHaveCount(3);
    expect(await altsOf(latest)).toEqual(['Google Financial Services Series', '', '']);
  });

  test('a Case Study’s related cards carry live’s alt text, empty where live’s is', async ({ page }) => {
    await page.goto('/case-studies/business-intelligence-in-finance/');
    const related = page.locator('[data-component="case-study-card"] img');
    await expect(related.first()).toHaveAttribute('alt', 'Google Financial Services Series');
    await expect(related.nth(1)).toHaveAttribute('alt', '');
    await expectLoaded(cardImages(page.getByRole('main')));
  });
});
