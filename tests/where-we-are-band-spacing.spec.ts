import { expect, test } from '@playwright/test';

// #542: the homepage's "Where we are" band pads live's 16px top and bottom,
// and its heading sits live's 2vw (up to 24px) margin below the band's top:
// 40px at 1440px, 23.8px at 390px. Read on chesamel.com with
// `node scripts/measure-live/measure.mjs /`, 6 Dec 2026 (section
// `py-4.wp-block-seoworks-map` pad 16px/16px, h2 mt 24px at 1440 and 7.8px at 390).
const join = (w: number) => Math.min(w * 0.02, 24);

for (const width of [390, 768, 1024, 1440, 1920]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    test(`"Where we are" band has live's top and bottom spacing`, async ({ page }) => {
      await page.goto('/');
      const m = await page.evaluate(() => {
        const h = document.getElementById('where-we-are');
        const band = h?.closest('section');
        if (!h || !band) return null;
        const cs = getComputedStyle(band);
        return {
          top: parseFloat(cs.paddingTop),
          bottom: parseFloat(cs.paddingBottom),
          heading: h.getBoundingClientRect().top - band.getBoundingClientRect().top,
        };
      });
      expect(m, 'no "Where we are" band').not.toBeNull();
      expect(m!.top).toBe(16);
      expect(m!.bottom).toBe(16);
      expect(m!.heading).toBeCloseTo(16 + join(width), 0);
    });
  });
}
