import { expect, test } from '@playwright/test';

// A Case Study's body headings take live's Heading 2 (#456). Live's values,
// from `node scripts/measure-live/measure.mjs
// /case-studies/the-founders-story-for-google-cloud/` on 6 Dec 2026: each of
// "The Story", "The Challenge", "Our Approach" and "The Result" 52px/57.2px
// weight 500 at 1440px, 44.5831px/49.0414px on phones.
const widths = [
  { width: 1440, size: '52px', lineHeight: '57.2px' },
  { width: 390, size: '44.583px', lineHeight: '49.0413px' },
];

for (const { width, size, lineHeight } of widths) {
  test(`a Case Study's body h2s measure as live at ${width}px (#456)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/case-studies/the-founders-story-for-google-cloud/');
    const found = await page.locator('[data-case-study-body] h2').evaluateAll((els) =>
      els.map((el) => {
        const s = getComputedStyle(el);
        return [el.textContent?.trim(), s.fontSize, s.lineHeight, s.fontWeight];
      }),
    );
    expect(found).toEqual(
      ['The Story', 'The Challenge', 'Our Approach', 'The Result'].map((text) => [
        text,
        size,
        lineHeight,
        '500',
      ]),
    );
  });
}
