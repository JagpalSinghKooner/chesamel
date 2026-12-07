import { expect, test, type Page } from '@playwright/test';

// #483: where a Section's heading, text and buttons sit below 1024px, as
// live's (read on chesamel.com with `node scripts/measure-live/measure.mjs`,
// 6 Dec 2026). Sizes follow Tailwind's steps (ADR-0015); only the structure
// is checked here.
//   Group Brands: stacked below 768px, side by side from 768px, centred on
//     one line.
//   Our Team's intro: the text under the heading at every width.
//   The full "Join us" band: under the photo below 768px, stacked; from 768px
//     the text sits beside the heading (Careers and Our Team: heading, text
//     and button on one row, the button on the heading's line).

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
const brandParts = ['h2', 'h2 + p', 'a[href="/who-we-are/network/"]'];
const team = '[data-team-directory]';
const join = '[data-component="section-join-us"][data-layout="full"]';
const joinParts = ['h2', 'p.text-muted-on-dark', 'a', 'img'];
const joinRows = [
  { path: '/careers/', section: '[data-component="section-join-us"][data-layout="full-flush"]' },
  { path: '/who-we-are/our-team/', section: '[data-component="section-join-us"][data-layout="full-fluid"]' },
];

for (const width of [390, 640, 767]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });

    test('Group Brands stacks its heading, text and button', async ({ page }) => {
      await page.goto('/who-we-are/');
      const [h, p, a] = (await boxes(page, brands, brandParts))!;
      expect(p!.top).toBeGreaterThanOrEqual(h!.bottom - 1);
      expect(a!.top).toBeGreaterThanOrEqual(p!.bottom - 1);
      expect(Math.abs(p!.left - h!.left)).toBeLessThanOrEqual(1);
    });

    test('Our Team intro text sits under its heading', async ({ page }) => {
      await page.goto('/who-we-are/our-team/');
      const [h, p] = (await boxes(page, team, ['h2', 'h2 + p']))!;
      expect(p!.top).toBeGreaterThanOrEqual(h!.bottom - 1);
    });

    test('the full Join us band stacks its heading, text and button under the photo', async ({ page }) => {
      await page.goto('/culture/');
      const [h, p, a, img] = (await boxes(page, join, joinParts))!;
      expect(h!.top).toBeGreaterThanOrEqual(img!.bottom - 1);
      expect(p!.top).toBeGreaterThanOrEqual(h!.bottom - 1);
      expect(a!.top).toBeGreaterThanOrEqual(p!.bottom - 1);
    });

    for (const { path, section } of joinRows) {
      test(`the full Join us band on ${path} stacks as live's`, async ({ page }) => {
        await page.goto(path);
        const [h, p, a, img] = (await boxes(page, section, joinParts))!;
        expect(h!.top).toBeGreaterThanOrEqual(img!.bottom - 1);
        expect(p!.top).toBeGreaterThanOrEqual(h!.bottom - 1);
        expect(a!.top).toBeGreaterThanOrEqual(p!.bottom - 1);
      });
    }
  });
}

for (const width of [768, 900, 1023]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });

    test('Group Brands puts its text and button beside the heading', async ({ page }) => {
      await page.goto('/who-we-are/');
      const [h, p, a] = (await boxes(page, brands, brandParts))!;
      expect(p!.left).toBeGreaterThan(h!.right);
      expect(a!.left).toBeGreaterThan(p!.right);
      expect(Math.abs(p!.mid - h!.mid)).toBeLessThanOrEqual(1);
      expect(Math.abs(a!.mid - h!.mid)).toBeLessThanOrEqual(1);
    });

    test('Our Network Group Brands puts its text beside the heading', async ({ page }) => {
      await page.goto('/who-we-are/network/');
      const [h, p] = (await boxes(page, brands, ['h2', 'h2 + p']))!;
      expect(p!.left).toBeGreaterThan(h!.right);
      expect(Math.abs(p!.mid - h!.mid)).toBeLessThanOrEqual(1);
    });

    test('Our Team intro text sits under its heading', async ({ page }) => {
      await page.goto('/who-we-are/our-team/');
      const [h, p] = (await boxes(page, team, ['h2', 'h2 + p']))!;
      expect(p!.top).toBeGreaterThanOrEqual(h!.bottom - 1);
    });

    test('the full Join us band puts the text beside the heading', async ({ page }) => {
      await page.goto('/culture/');
      const [h, p] = (await boxes(page, join, joinParts))!;
      expect(p!.left).toBeGreaterThan(h!.right);
      expect(Math.abs(p!.mid - h!.mid)).toBeLessThanOrEqual(1);
    });

    for (const { path, section } of joinRows) {
      test(`the full Join us band on ${path} keeps heading, text and button on one row`, async ({ page }) => {
        await page.goto(path);
        const [h, p, a] = (await boxes(page, section, joinParts))!;
        expect(p!.left).toBeGreaterThan(h!.right);
        expect(a!.left).toBeGreaterThan(p!.right);
        // The button stays on the heading's line, inside the window.
        expect(Math.abs(a!.mid - p!.mid)).toBeLessThanOrEqual(1);
        expect(a!.right).toBeLessThanOrEqual(width);
      });
    }
  });
}
