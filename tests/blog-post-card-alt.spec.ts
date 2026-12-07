import { test, expect, type Page } from '@playwright/test';

// Blog Post card images carry the post's own alt text, as live's do (#707),
// and stay empty where live's are. Live's alts, in live's card order, from
// `node scripts/measure-live/text.mjs /insights/blog/` and
// `/insights/news/` (7 Dec 2026).
const cardImages = (page: Page) => page.getByRole('main').locator('[data-component="blog-post-card"]:visible [data-card-image] img');

// Alt text shows on screen only when its image fails to load, so every card
// image loading means the change is not visible.
async function expectLoaded(page: Page) {
  const images = cardImages(page);
  for (const image of await images.all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  }
}

test.describe('Blog Post card image alt text', () => {
  test('the Blog listing’s first six cards carry live’s alt text', async ({ page }) => {
    await page.goto('/insights/blog/');
    const images = cardImages(page);
    await expect(images).toHaveCount(6);
    const alts = await images.evaluateAll((imgs) => imgs.map((img) => img.getAttribute('alt')));
    expect(alts).toEqual([
      'AI Adoption in Marketing Closing the Say-Do Gap',
      'Partner risk scorecard covering messaging, scope, pricing, escalation and content.',
      'flexible workforce planning',
      'Chesamel team discussing technology, talent and business growth at LEAP KSA',
      'Five gates for moving agentic AI from pilot to production',
      'Signal Cloud model showing B2B buyer intent beyond the traditional marketing funnel',
    ]);
    await expectLoaded(page);
  });

  test('the News listing’s first six cards carry live’s alt text, empty where live’s is', async ({ page }) => {
    await page.goto('/insights/news/');
    const images = cardImages(page);
    await expect(images).toHaveCount(6);
    const alts = await images.evaluateAll((imgs) => imgs.map((img) => img.getAttribute('alt')));
    expect(alts).toEqual([
      'Business Resilience in Qatar Chesamel Roundtable',
      'Chesamel joins the Anthropic Claude Partner Network',
      '',
      '',
      '',
      '',
    ]);
    await expectLoaded(page);
  });
});
