import { expect, test } from '@playwright/test';

// #532: the call to action band's text, buttons and width as live's. Read on
// chesamel.com with `node scripts/measure-live/measure.mjs
// --widths=390,768,1024,1440,1920 /careers/ /who-we-are/ /what-we-do/`,
// 6 Dec 2026: the text on a 1:1 line, 14.44px at 390px and 20px at 1440px and
// 1920px, the buttons about 34px under it (33.6 to 34.6px read from rounded
// tops) and 14px apart, and the content as wide as the site's other Sections,
// so "Want to transform your business?" fits on one line at 1440px. Between
// 390px and 1024px the text keeps live's phone size and takes its wide size
// from 1024px (live's 16.8px and 18.4px at 768px and 1024px scale with the
// screen), as #85 settled for all type (docs/changes-from-live.md).
const textSize = (w: number) => (w < 1024 ? 14.4375 : 20);

const cases = [
  { path: '/careers/', heading: 'Want to get involved?' },
  { path: '/who-we-are/', heading: 'Want to transform your business?' },
];

for (const width of [390, 768, 1024, 1440, 1920]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    for (const { path, heading } of cases) {
      test(`${path} "${heading}" text, buttons and width match live's`, async ({ page }) => {
        await page.goto(path);
        const m = await page.evaluate((name) => {
          const band = document.querySelector('[data-component="cta"]');
          const h = band?.querySelector('h2');
          if (!h || (h.textContent ?? '').replace(/\s+/g, ' ').trim() !== name) return null;
          const p = h.nextElementSibling as HTMLElement;
          const row = p.nextElementSibling as HTMLElement;
          const buttons = [...row.children].map((b) => b.getBoundingClientRect());
          const cs = getComputedStyle(p);
          const hs = getComputedStyle(h);
          return {
            size: parseFloat(cs.fontSize),
            line: parseFloat(cs.lineHeight),
            under: buttons[0].top - p.getBoundingClientRect().bottom,
            apart: buttons[1].left - buttons[0].right,
            headingLines: Math.round(h.getBoundingClientRect().height / parseFloat(hs.lineHeight)),
            // The content box, inside the side gutters (live's row is 1280px).
            container: (() => {
              const c = h.parentElement as HTMLElement;
              const s = getComputedStyle(c);
              return c.getBoundingClientRect().width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
            })(),
          };
        }, heading);
        expect(m, `no call to action "${heading}"`).not.toBeNull();
        expect(m!.size).toBeCloseTo(textSize(width), 1);
        expect(m!.line).toBeCloseTo(m!.size, 1);
        expect(m!.under).toBeCloseTo(34, 0);
        expect(m!.apart).toBeCloseTo(14, 0);
        if (width >= 1440) {
          expect(m!.container).toBe(1280);
          expect(m!.headingLines).toBe(1);
        }
      });
    }
  });
}
