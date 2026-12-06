import { expect, test } from '@playwright/test';

// #480: the call to action band's text sits as far under its heading as
// live's: live pads the band's h2 2vw at the bottom, up to 40px, as every
// stacked Section heading (#297). Read on chesamel.com with
// `node scripts/measure-live/measure.mjs /careers/ /who-we-are/ /industries/`,
// 6 Dec 2026: the text 28.8px under the heading at 1440px, 7.8px at 390px.
const gap = (w: number) => Math.min(w * 0.02, 40);

const cases = [
  { path: '/careers/', heading: 'Want to get involved?' },
  { path: '/who-we-are/', heading: 'Want to transform your business?' },
  { path: '/industries/', heading: 'Ready to get started?' },
];

for (const width of [390, 1024, 1440, 2560]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    for (const { path, heading } of cases) {
      test(`${path} "${heading}" text sits live's gap under the heading`, async ({ page }) => {
        await page.goto(path);
        const measured = await page.evaluate((name) => {
          const band = document.querySelector('[data-component="cta"]');
          const h = band?.querySelector('h2');
          if (!h || (h.textContent ?? '').replace(/\s+/g, ' ').trim() !== name) return null;
          const p = h.nextElementSibling!;
          return p.getBoundingClientRect().top - h.getBoundingClientRect().bottom;
        }, heading);
        expect(measured, `no call to action "${heading}"`).not.toBeNull();
        expect(measured!).toBeCloseTo(gap(width), 0);
      });
    }
  });
}
