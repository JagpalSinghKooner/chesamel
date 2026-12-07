import { expect, test, type Page } from '@playwright/test';

// #545: two Intro Sections placed as live's. Values read on chesamel.com with
// `node scripts/measure-live/measure.mjs --widths=390,768,1023,1024,1440
// /systango-partnership/ /who-we-are/`, 7 Dec 2026.
//   Systango's photo band ("A Strategic Partnership for …"): the first
//     paragraph sits 2vw under the heading at every width (h2 y 60 four lines
//     of 49.04px, p y 264 at 390px: 7.8px; 28.6px at 1440px).
//   Who We Are's "By Choosing Us" (#563): stacked 5vw apart below 768px
//     (h2 y 70, p y 237, a y 364 at 390px: 19.5px), then heading, text and
//     button side by side from 768px, 5vw apart up to 48px (38.4px at 768px,
//     48px at 1023px), the button ending on the gutter.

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

    test("Systango's partnership text sits 2vw under its heading", async ({ page }) => {
      await page.goto('/systango-partnership/');
      const [h, p] = (await parts(page, 'A Strategic Partnership', ['h2', 'p']))!;
      expect(p.top - h.bottom).toBeCloseTo(Math.min(width * 0.02, 40), 0);
    });

    test('Who We Are\'s "By Choosing Us" places its heading, text and button as live\'s', async ({ page }) => {
      await page.goto('/who-we-are/');
      const [h, p, a] = (await parts(page, 'By Choosing Us', ['h2', 'p', 'a']))!;
      const gap = Math.min(width * 0.05, 48);
      if (width < 768) {
        expect(p.top - h.bottom).toBeCloseTo(gap, 0);
        expect(a.top - p.bottom).toBeCloseTo(gap, 0);
        expect(p.left).toBeCloseTo(h.left, 0);
      } else {
        expect(p.left - h.right).toBeCloseTo(gap, 0);
        expect(a.left).toBeGreaterThanOrEqual(p.right + gap - 1);
        // The container is 1328px wide at most, with a 24px gutter from 640px.
        expect(a.right).toBeCloseTo(width >= 1328 ? (width + 1328) / 2 - 24 : width - 24, 0);
      }
    });
  });
}
