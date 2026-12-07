import { expect, test } from '@playwright/test';

// #532: the call to action band's buttons sit under its text, side by side,
// as live's (`node scripts/measure-live/measure.mjs
// --widths=390,768,1024,1440,1920 /careers/ /who-we-are/ /what-we-do/`,
// 6 Dec 2026).

const cases = [
  { path: '/careers/', heading: 'Want to get involved?' },
  { path: '/who-we-are/', heading: 'Want to transform your business?' },
];

for (const width of [390, 768, 1024, 1440, 1920]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    for (const { path, heading } of cases) {
      test(`${path} "${heading}" buttons sit under the text, side by side`, async ({ page }) => {
        await page.goto(path);
        const m = await page.evaluate((name) => {
          const band = document.querySelector('[data-component="cta"]');
          const h = band?.querySelector('h2');
          if (!h || (h.textContent ?? '').replace(/\s+/g, ' ').trim() !== name) return null;
          const p = h.nextElementSibling as HTMLElement;
          const row = p.nextElementSibling as HTMLElement;
          const buttons = [...row.children].map((b) => b.getBoundingClientRect());
          return {
            under: buttons[0].top - p.getBoundingClientRect().bottom,
            apart: buttons[1].left - buttons[0].right,
            tops: Math.abs(buttons[1].top - buttons[0].top),
          };
        }, heading);
        expect(m, `no call to action "${heading}"`).not.toBeNull();
        expect(m!.under).toBeGreaterThanOrEqual(0);
        expect(m!.apart).toBeGreaterThanOrEqual(0);
        expect(m!.tops).toBeLessThanOrEqual(2);
      });
    }
  });
}
