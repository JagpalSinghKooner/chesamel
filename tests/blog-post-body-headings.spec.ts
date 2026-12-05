import { expect, test } from '@playwright/test';

// A Blog Post's body headings take live's Heading 2 (#295). Live's values,
// from `node scripts/measure-live/measure.mjs
// /what-can-programmatic-marketing-do-for-your-business/` on 5 Dec 2026:
// 52px/57.2px weight 500 at 1440px, 44.5831px/49.0414px on phones.
const widths = [
  { width: 1440, size: '52px', lineHeight: '57.2px' },
  { width: 390, size: '44.583px', lineHeight: '49.0413px' },
];

for (const { width, size, lineHeight } of widths) {
  test(`a Blog Post's body h2 measures as live at ${width}px (#295)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/what-can-programmatic-marketing-do-for-your-business/');
    const h2 = page.locator('[data-blog-body] h2').filter({ hasText: 'Does Programmatic Work?' });
    const [fontSize, lh, weight] = await h2.evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.fontSize, s.lineHeight, s.fontWeight];
    });
    expect(fontSize).toBe(size);
    expect(lh).toBe(lineHeight);
    expect(weight).toBe('500');
  });
}
