import { expect, test, type Page } from '@playwright/test';

// #483: where a Section's heading, text and buttons sit below 1024px, as
// live's. Values read on chesamel.com with `node scripts/measure-live/measure.mjs
// --widths=390,640,700,767,768,782,900,1023,1024 /who-we-are/
// /who-we-are/network/ /who-we-are/our-team/ /culture/`, 6 Dec 2026.
//   Group Brands: stacked 5vw apart below 768px (19.5px at 390px, 32px at
//     640px), side by side from 768px, centred on one line.
//   Our Team's intro: the text 5vw under the heading (19.5px at 390px,
//     38.4px at 768px, 51.15px at 1023px).
//   The full "Join us" band: stacked 32px apart below 768px, 60px under the
//     photo; from 768px the heading starts 219px in from the gutter and the
//     text sits beside it.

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

for (const width of [390, 640, 767]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });

    test('Group Brands stacks its heading, text and button 5vw apart', async ({ page }) => {
      await page.goto('/who-we-are/');
      const [h, p, a] = (await boxes(page, brands, brandParts))!;
      expect(p!.top - h!.bottom).toBeCloseTo(width * 0.05, 0);
      expect(a!.top - p!.bottom).toBeCloseTo(width * 0.05, 0);
      expect(p!.left).toBeCloseTo(h!.left, 0);
    });

    test('Our Team intro text sits 5vw under its heading', async ({ page }) => {
      await page.goto('/who-we-are/our-team/');
      const [h, p] = (await boxes(page, team, ['h2', 'h2 + p']))!;
      expect(p!.top - h!.bottom).toBeCloseTo(width * 0.05, 0);
    });

    test('the full Join us band stacks 32px apart, 60px under the photo', async ({ page }) => {
      await page.goto('/culture/');
      const [h, p, a, img] = (await boxes(page, join, joinParts))!;
      expect(h!.top - img!.bottom).toBeCloseTo(60, 0);
      expect(p!.top - h!.bottom).toBeCloseTo(32, 0);
      expect(a!.top - p!.bottom).toBeCloseTo(32, 0);
    });
  });
}

for (const width of [768, 900, 1023]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });

    test('Group Brands puts its text and button beside the heading', async ({ page }) => {
      await page.goto('/who-we-are/');
      const [h, p, a] = (await boxes(page, brands, brandParts))!;
      const gap = Math.min(width * 0.05, 48);
      expect(p!.left).toBeGreaterThanOrEqual(h!.right + gap - 1);
      expect(a!.left).toBeGreaterThanOrEqual(p!.right + gap - 1);
      expect(p!.mid).toBeCloseTo(h!.mid, 0);
      expect(a!.mid).toBeCloseTo(h!.mid, 0);
    });

    test('Our Network Group Brands puts its text beside the heading', async ({ page }) => {
      await page.goto('/who-we-are/network/');
      const [h, p] = (await boxes(page, brands, ['h2', 'h2 + p']))!;
      expect(p!.left).toBeGreaterThanOrEqual(h!.right + Math.min(width * 0.05, 48) - 1);
      expect(p!.mid).toBeCloseTo(h!.mid, 0);
    });

    test('Our Team intro text sits 5vw under its heading', async ({ page }) => {
      await page.goto('/who-we-are/our-team/');
      const [h, p] = (await boxes(page, team, ['h2', 'h2 + p']))!;
      expect(p!.top - h!.bottom).toBeCloseTo(width * 0.05, 0);
    });

    test('the full Join us band puts the text beside the heading, past the disc', async ({ page }) => {
      await page.goto('/culture/');
      const [h, p] = (await boxes(page, join, joinParts))!;
      // Our gutter is 24px from 640px (#85), and live's heading sits 219px past it.
      expect(h!.left).toBeCloseTo(24 + 219, 0);
      expect(p!.left).toBeGreaterThan(h!.right);
      expect(p!.mid).toBeCloseTo(h!.mid, 0);
    });
  });
}
