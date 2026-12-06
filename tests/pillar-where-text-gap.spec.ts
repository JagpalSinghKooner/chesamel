import { expect, test } from '@playwright/test';

// #481: the text under "How we add value" and "Where we are" sits as far
// under the heading as live's. Live pads "How we add value" 2vw at the
// bottom, up to 40px (28.8px at 1440px, 7.8px at 390px), and gives "Where we
// are" a 2vw margin up to 24px (24px at 1440px, 7.8px at 390px). Values read
// on chesamel.com with `node scripts/measure-live/measure.mjs / /insights/our-work/`,
// 6 Dec 2026.
const section = (w: number) => Math.min(w * 0.02, 40);
const join = (w: number) => Math.min(w * 0.02, 24);

const cases: { path: string; id: string; gap: (w: number) => number }[] = [
  { path: '/', id: 'how-we-add-value', gap: section },
  { path: '/insights/our-work/', id: 'how-we-add-value', gap: section },
  { path: '/', id: 'where-we-are', gap: join },
];

for (const width of [390, 768, 1024, 1440, 1920, 2560]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    for (const { path, id, gap } of cases) {
      test(`${path} #${id} text sits live's gap under the heading`, async ({ page }) => {
        await page.goto(path);
        const measured = await page.evaluate((hid) => {
          const h = document.getElementById(hid);
          const p = h?.nextElementSibling;
          if (!h || !p) return null;
          return p.getBoundingClientRect().top - h.getBoundingClientRect().bottom;
        }, id);
        expect(measured, `no #${id} heading with text`).not.toBeNull();
        expect(measured!).toBeCloseTo(gap(width), 0);
      });
    }
  });
}
