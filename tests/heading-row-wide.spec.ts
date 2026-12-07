import { expect, test, type Page } from '@playwright/test';

// #561: Group Brands and the full "Join us" band from 1024px, as live's: one
// flex row spread across the container, never equal columns. Values read on
// chesamel.com with `node scripts/measure-live/measure.mjs
// --widths=1024,1248,1440 /who-we-are/ /who-we-are/network/ /culture/
// /careers/ /who-we-are/our-team/`, 7 Dec 2026, in a 1280px row at 1440px
// (x 80 to 1360) and live's 922px row at 1024px (5vw gutters; ours 24px, #85):
//   Who We Are's Group Brands (with a button): heading 27% of the row, text
//     45%, the button on the end: widths 346, 576, 188 and lefts 80, 511,
//     1172 at 1440px.
//   Our Network's (no button): the heading as wide as it needs, the text 52%
//     ending on the gutter: widths 422, 666 and lefts 80, 694 at 1440px.
//   The full "Join us" band: a row starting 219px past the gutter (x 299 at
//     1440px), the heading 20% of it and the text 40%, the button ending on
//     the gutter (widths 212, 424 and lefts 299, 632, 1177 at 1440px on
//     /culture/), in 3vw of padding up to 40px (the text 31px under the photo
//     at 1024px, 40px at 1440px).

type Box = { top: number; bottom: number; left: number; right: number; width: number; mid: number };

async function boxes(page: Page, section: string, parts: string[]) {
  return page.evaluate(
    ([s, ps]) => {
      const root = document.querySelector(s);
      if (!root) return null;
      return ps.map((p) => {
        const el = root.querySelector(p);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, mid: (r.top + r.bottom) / 2 };
      });
    },
    [section, parts] as const,
  ) as Promise<(Box | null)[] | null>;
}

const brands = '[data-component="section-brands"]';
const joinParts = ['h2', 'p.text-muted-on-dark', 'a', 'img'];
const joins = [
  { path: '/culture/', layout: 'full' },
  { path: '/careers/', layout: 'full-flush' },
  { path: '/who-we-are/our-team/', layout: 'full-fluid' },
];

for (const width of [1024, 1248, 1440]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    // The container's content box: our 24px gutter, up to 1280px wide.
    const start = Math.max(24, (width - 1280) / 2);
    const end = width - start;
    const row = end - start;

    test('Who We Are Group Brands: heading 27%, text 45%, button on the end', async ({ page }) => {
      await page.goto('/who-we-are/');
      const [h, p, a] = (await boxes(page, brands, ['h2', 'h2 + p', 'a[href="/who-we-are/network/"]']))!;
      expect(h!.left).toBeCloseTo(start, 0);
      expect(p!.width).toBeLessThanOrEqual(row * 0.45 + 1);
      expect(a!.right).toBeCloseTo(end, 0);
      // Spread: the free space splits evenly either side of the text.
      expect(Math.abs(p!.left - h!.right - (a!.left - p!.right))).toBeLessThanOrEqual(2);
      expect(p!.mid).toBeCloseTo(h!.mid, 0);
    });

    test('Our Network Group Brands: the text 52% wide, ending on the gutter', async ({ page }) => {
      await page.goto('/who-we-are/network/');
      const [h, p] = (await boxes(page, brands, ['h2', 'h2 + p']))!;
      expect(h!.left).toBeCloseTo(start, 0);
      // Within 2px (#634): at 1024px it shrinks a little beside the heading, as live's (475px of 479).
      expect(Math.abs(p!.width - row * 0.52)).toBeLessThanOrEqual(2);
      expect(p!.right).toBeCloseTo(end, 0);
    });

    for (const { path, layout } of joins) {
      test(`the full Join us band on ${path}: a row past the disc, spread to the gutter`, async ({ page }) => {
        await page.goto(path);
        const [h, p, a, img] = (await boxes(page, `[data-component="section-join-us"][data-layout="${layout}"]`, joinParts))!;
        const joinRow = end - (start + 219);
        expect(h!.left).toBeCloseTo(start + 219, 0);
        expect(h!.width).toBeLessThanOrEqual(joinRow * 0.2 + 1);
        expect(Math.abs(p!.width - joinRow * 0.4)).toBeLessThanOrEqual(2);
        expect(a!.right).toBeCloseTo(end, 0);
        expect(Math.abs(p!.left - h!.right - (a!.left - p!.right))).toBeLessThanOrEqual(2);
        expect(p!.top - img!.bottom).toBeCloseTo(Math.min(width * 0.03, 40), 0);
        expect(p!.mid).toBeCloseTo(h!.mid, 0);
      });
    }
  });
}
