import { expect, test, type Page } from '@playwright/test';

// #545: two Intro Sections placed as live's (`node scripts/measure-live/measure.mjs
// --widths=390,768,1023,1024,1440 /systango-partnership/ /who-we-are/`,
// 7 Dec 2026).
//   Systango's photo band ("A Strategic Partnership for …"): the first
//     paragraph sits under the heading at every width.
//   Who We Are's "By Choosing Us" (#563): heading, text and button stacked
//     below 768px, then side by side from 768px, the button inside the window.

type Box = { top: number; bottom: number; left: number; right: number };

async function parts(page: Page, heading: string, selectors: string[]) {
  return page.evaluate(
    ([text, sels]) => {
      const h = [...document.querySelectorAll('h2')].find((el) => el.textContent?.trim().startsWith(text));
      const root = h?.closest('[data-component="section-intro"]');
      if (!root) return null;
      // Each selector's first match after the heading, in document order.
      const after = (s: string) => [...root.querySelectorAll(s)].find((el) => el === h || h!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)!;
      return sels.map((s) => {
        const r = after(s).getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
      });
    },
    [heading, selectors] as const,
  ) as Promise<Box[] | null>;
}

for (const width of [390, 767, 768, 1023, 1024, 1440]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });

    test("Systango's partnership text sits under its heading", async ({ page }) => {
      await page.goto('/systango-partnership/');
      const [h, p] = (await parts(page, 'A Strategic Partnership', ['h2', 'p']))!;
      expect(p.top).toBeGreaterThanOrEqual(h.bottom);
    });

    test('Who We Are\'s "By Choosing Us" places its heading, text and button as live\'s', async ({ page }) => {
      await page.goto('/who-we-are/');
      const [h, p, a] = (await parts(page, 'By Choosing Us', ['h2', 'p', 'a']))!;
      if (width < 768) {
        expect(p.top).toBeGreaterThanOrEqual(h.bottom);
        expect(a.top).toBeGreaterThanOrEqual(p.bottom);
        expect(Math.abs(p.left - h.left)).toBeLessThanOrEqual(1);
      } else {
        expect(p.left).toBeGreaterThanOrEqual(h.right);
        expect(a.left).toBeGreaterThanOrEqual(p.right);
        expect(a.right).toBeLessThanOrEqual(width);
      }
    });
  });
}
