import { expect, test } from '@playwright/test';

// #482: two Sections' first paragraph sits as far under the heading as live's.
// Read on chesamel.com with `node scripts/measure-live/measure.mjs
// --widths=390,768,1024,1440,1920 /what-we-do/ /industries/finance/` and
// `--widths=390,1440 /services/digital-transformation/
// /services/hybrid-workforce/ /industries/energy/`, 6 Dec 2026:
//   - "Start with an Exploratory Assessment" pads its h2 46px at every width
//   - an Industry's experience band ("Helping finance grow") pads its h2 3vw,
//     up to 40px: 11.7px at 390px, 40px at 1440px
const exploratory = () => 46;
const experience = (w: number) => Math.min(w * 0.03, 40);

const cases = [
  { path: '/what-we-do/', heading: 'Start with an Exploratory Assessment', gap: exploratory },
  { path: '/services/digital-transformation/', heading: 'Start with an Exploratory Assessment', gap: exploratory },
  { path: '/services/hybrid-workforce/', heading: 'Start with an Exploratory Assessment', gap: exploratory },
  { path: '/services/marketing-engine/', heading: 'Start with an Exploratory Assessment', gap: exploratory },
  { path: '/services/investment-impact-transformation/', heading: 'Start with an Exploratory Assessment', gap: exploratory },
  { path: '/industries/finance/', heading: 'Helping finance grow', gap: experience },
  { path: '/industries/energy/', heading: "Tech for tomorrow's planet", gap: experience },
];

for (const width of [390, 768, 1024, 1440, 1920]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    for (const { path, heading, gap } of cases) {
      test(`${path} "${heading}" text sits live's gap under the heading`, async ({ page }) => {
        await page.goto(path);
        const measured = await page.evaluate((name) => {
          const h = [...document.querySelectorAll('h2')].find((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim() === name);
          if (!h) return null;
          // The heading stands alone in its <hgroup>; the text follows it.
          const p = (h.closest('hgroup') ?? h).nextElementSibling!;
          return p.getBoundingClientRect().top - h.getBoundingClientRect().bottom;
        }, heading);
        expect(measured, `no heading "${heading}"`).not.toBeNull();
        expect(measured!).toBeCloseTo(gap(width), 0);
      });
    }
  });
}
