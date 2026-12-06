import { expect, test } from '@playwright/test';

// #544: "Start with an Exploratory Assessment" spaces what follows its text as
// live does. Read on chesamel.com with `node scripts/measure-live/measure.mjs
// /what-we-do/ /services/digital-transformation/ /services/hybrid-workforce/`,
// 6 Dec 2026, at 1440px and 390px: each p `mb 43px` before the next paragraph,
// What We Do's "/ services & sub services" label and a Pillar's button; What
// We Do's button sits 43px under its list (last li bottom 580, button y 623 at
// 1440px). The label's own gap to the list (27px on live) isn't this ticket's.
const gap = 43;
const heading = 'Start with an Exploratory Assessment';
const paths = [
  '/what-we-do/',
  '/services/digital-transformation/',
  '/services/hybrid-workforce/',
  '/services/marketing-engine/',
  '/services/investment-impact-transformation/',
];

for (const width of [390, 768, 1024, 1440, 1920]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    for (const path of paths) {
      test(`${path} "${heading}" spaces what follows its text 43px`, async ({ page }) => {
        await page.goto(path);
        // Read every box in one frame: each element after the heading, and the
        // gap from the one before it (skipping the first, which sits under the
        // heading, #482, and the list under its label).
        const gaps = await page.evaluate((name) => {
          const h = [...document.querySelectorAll('h2')].find((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim() === name);
          if (!h) return null;
          const items: Element[] = [];
          for (let el = (h.closest('hgroup') ?? h).nextElementSibling; el; el = el.nextElementSibling) items.push(el);
          return items.slice(1).flatMap((el, i) =>
            el.tagName === 'UL' ? [] : [{ tag: el.tagName, gap: el.getBoundingClientRect().top - items[i].getBoundingClientRect().bottom }],
          );
        }, heading);
        expect(gaps, `no heading "${heading}"`).not.toBeNull();
        expect(gaps!.length).toBeGreaterThan(0);
        for (const { tag, gap: measured } of gaps!) expect(measured, `gap before ${tag}`).toBeCloseTo(gap, 0);
      });
    }
  });
}
