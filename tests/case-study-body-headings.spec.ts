import { expect, test } from '@playwright/test';

// A Case Study's body headings take live's Heading 2 (#456). Live's, from
// `node scripts/measure-live/measure.mjs
// /case-studies/the-founders-story-for-google-cloud/` on 6 Dec 2026: "The
// Story", "The Challenge", "Our Approach" and "The Result", weight 500, at
// 1440px and on phones.
for (const width of [1440, 390]) {
  test(`a Case Study's body h2s read as live's at ${width}px (#456)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/case-studies/the-founders-story-for-google-cloud/');
    const found = await page.locator('[data-case-study-body] h2').evaluateAll((els) =>
      els.map((el) => [el.textContent?.trim(), getComputedStyle(el).fontWeight]),
    );
    expect(found).toEqual(['The Story', 'The Challenge', 'Our Approach', 'The Result'].map((text) => [text, '500']));
  });
}
