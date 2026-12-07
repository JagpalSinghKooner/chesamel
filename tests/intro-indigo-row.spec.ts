import { expect, test, type Page } from '@playwright/test';

// #760: the two Indigo row Intro Sections sit side by side from 768px and
// stack below it, as live's (`node scripts/measure-live/measure.mjs
// --widths=390,768,1024,1440 /what-we-do/ /systango-partnership/`, 7 Dec 2026:
// `call-to-action-inner` is a flex column at 390px and a flex row from 768px).
//   What We Do's "Discover our approach": heading (its button under it), then
//     each paragraph in a column of its own.
//   Systango's "Ready to Transform": heading, text, then the button at the end.

type Box = { top: number; bottom: number; left: number; right: number };

// Every box read in one frame, each selector's first match after the heading.
async function parts(page: Page, heading: string, selectors: string[]) {
  return page.evaluate(
    ([text, sels]) => {
      const h = [...document.querySelectorAll('h2')].find((el) => el.textContent?.trim().startsWith(text));
      const root = h?.closest('[data-component="section-intro"]');
      if (!root) return null;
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

    test('What We Do\'s "Discover our approach" places its heading, text and button as live\'s', async ({ page }) => {
      await page.goto('/what-we-do/');
      const [h, a, p1, p2] = (await parts(page, 'Discover our approach', ['h2', 'a', 'p', 'p + p']))!;
      expect(a.top).toBeGreaterThanOrEqual(h.bottom);
      if (width < 768) {
        expect(p1.top).toBeGreaterThanOrEqual(a.bottom);
        expect(p2.top).toBeGreaterThanOrEqual(p1.bottom);
      } else {
        expect(p1.left).toBeGreaterThanOrEqual(h.right);
        expect(p2.left).toBeGreaterThanOrEqual(p1.right);
        expect(p2.right).toBeLessThanOrEqual(width);
      }
    });

    test('Systango\'s "Ready to Transform" places its heading, text and button as live\'s', async ({ page }) => {
      await page.goto('/systango-partnership/');
      const [h, p, a] = (await parts(page, 'Ready to Transform', ['h2', 'p', 'a']))!;
      if (width < 768) {
        expect(p.top).toBeGreaterThanOrEqual(h.bottom);
        expect(a.top).toBeGreaterThanOrEqual(p.bottom);
      } else {
        expect(p.left).toBeGreaterThanOrEqual(h.right);
        expect(a.left).toBeGreaterThanOrEqual(p.right);
        expect(a.right).toBeLessThanOrEqual(width);
      }
    });
  });
}
