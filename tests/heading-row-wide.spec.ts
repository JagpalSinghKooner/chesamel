import { expect, test, type Page } from '@playwright/test';

// #561: Group Brands and the full "Join us" band from 1024px, as live's: one
// flex row spread across the container, never equal columns.
//   Who We Are's Group Brands (with a button): heading, text, then the button
//     on the end, the free space split evenly either side of the text.
//   Our Network's (no button): the text beside the heading.
//   The full "Join us" band: heading, text and button in one row, spread the
//     same way, the text below the photo.
// Sizes follow Tailwind's standard steps (ADR-0015), so only the order and
// the row are checked.

type Box = { top: number; bottom: number; left: number; right: number; mid: number };

async function boxes(page: Page, section: string, parts: string[]) {
  return page.evaluate(
    ([s, ps]) => {
      const root = document.querySelector(s);
      if (!root) return null;
      return ps.map((p) => {
        const el = root.querySelector(p);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, mid: (r.top + r.bottom) / 2 };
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

    test('Who We Are Group Brands: heading, text and button in one row, the button on the end', async ({ page }) => {
      await page.goto('/who-we-are/');
      const [h, p, a] = (await boxes(page, brands, ['h2', 'h2 + p', 'a[href="/who-we-are/network/"]']))!;
      expect(h!.right).toBeLessThanOrEqual(p!.left);
      expect(p!.right).toBeLessThanOrEqual(a!.left);
      // Spread: the free space splits evenly either side of the text.
      expect(Math.abs(p!.left - h!.right - (a!.left - p!.right))).toBeLessThanOrEqual(2);
      expect(Math.abs(p!.mid - h!.mid)).toBeLessThanOrEqual(1);
    });

    test('Our Network Group Brands: the text beside the heading', async ({ page }) => {
      await page.goto('/who-we-are/network/');
      const [h, p] = (await boxes(page, brands, ['h2', 'h2 + p']))!;
      expect(h!.right).toBeLessThanOrEqual(p!.left);
    });

    for (const { path, layout } of joins) {
      test(`the full Join us band on ${path}: one row below the photo, spread to the end`, async ({ page }) => {
        await page.goto(path);
        const [h, p, a, img] = (await boxes(page, `[data-component="section-join-us"][data-layout="${layout}"]`, joinParts))!;
        expect(h!.right).toBeLessThanOrEqual(p!.left);
        expect(p!.right).toBeLessThanOrEqual(a!.left);
        expect(Math.abs(p!.left - h!.right - (a!.left - p!.right))).toBeLessThanOrEqual(2);
        expect(p!.top).toBeGreaterThanOrEqual(img!.bottom);
        expect(Math.abs(p!.mid - h!.mid)).toBeLessThanOrEqual(1);
      });
    }
  });
}
