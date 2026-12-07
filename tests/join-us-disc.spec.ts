import { expect, test } from '@playwright/test';

// #560: the full "Join us" band's "+" disc, in live's place. Read on
// chesamel.com with `node scripts/measure-live/measure.mjs
// --widths=390,640,767,768,1000,1023,1024,1440 /culture/ /careers/
// /who-we-are/our-team/`, 7 Dec 2026: below 768px the disc sits at the end of
// the content, from 768px at the start, at 1024px and 1440px too; at every
// width it straddles the photo's bottom edge, its "+" centred in it.

const bands = [
  { path: '/culture/', layout: 'full' },
  { path: '/careers/', layout: 'full-flush' },
  { path: '/who-we-are/our-team/', layout: 'full-fluid' },
];

const cases = [
  { width: 390, side: 'end' },
  { width: 767, side: 'end' },
  { width: 768, side: 'start' },
  { width: 1024, side: 'start' },
  { width: 1440, side: 'start' },
] as const;

for (const { width, side } of cases) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });

    for (const { path, layout } of bands) {
      test(`the Join us disc on ${path} is at the ${side}, over the photo's bottom edge`, async ({ page }) => {
        await page.goto(path);
        // One evaluate, so every box comes from the same frame.
        const b = await page.evaluate((l) => {
          const band = document.querySelector(`[data-component="section-join-us"][data-layout="${l}"]`)!;
          const box = (e: Element) => e.getBoundingClientRect().toJSON() as DOMRect;
          const disc = band.querySelector('[data-join-us-disc]')!;
          return { img: box(band.querySelector('img')!), disc: box(disc), svg: box(disc.querySelector('svg')!), content: (() => {
            const c = disc.parentElement!;
            const r = c.getBoundingClientRect();
            const s = getComputedStyle(c);
            return { left: r.left, right: r.right - parseFloat(s.paddingRight) };
          })() };
        }, layout);
        expect(b.disc.width).toBeGreaterThan(0);
        expect(b.disc.top).toBeLessThan(b.img.bottom);
        expect(b.disc.bottom).toBeGreaterThan(b.img.bottom);
        if (side === 'end') expect(b.content.right - b.disc.right).toBeCloseTo(0, 0);
        else expect(b.disc.left + b.disc.width / 2).toBeLessThan((b.content.left + b.content.right) / 2);
        expect(b.svg.left + b.svg.width / 2).toBeCloseTo(b.disc.left + b.disc.width / 2, 0);
        expect(b.svg.top + b.svg.height / 2).toBeCloseTo(b.disc.top + b.disc.height / 2, 0);
      });
    }
  });
}
