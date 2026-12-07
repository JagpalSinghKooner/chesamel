import { expect, test } from '@playwright/test';

// #560: the full "Join us" band's "+" disc, at live's size and place. Values
// read on chesamel.com with `node scripts/measure-live/measure.mjs
// --widths=390,640,767,768,1000,1023,1024,1440 /culture/ /careers/
// /who-we-are/our-team/`, 7 Dec 2026, from the disc's flex box (114px wide
// below 768px, 164px from 768px) and its 36px or 56px "+" (svg 296,230 at
// 390px; 92,240 at 768px; 134,240 at 1440px, the band's top at 0):
//   below 768px a 114px disc at the end of the content, its top 65px above
//     the photo's bottom (256 - 65 = 191, the "+" centred at 248);
//   from 768px a 164px disc at the start, its top 70px above it (186, the
//     "+" centred at 268), at 1024px and 1440px too.
// Its side follows our gutter (20px, 24px from 640px), as every Section's
// does (PM, 2 Dec, answer on #85); live's is 5vw.

const bands = [
  { path: '/culture/', layout: 'full' },
  { path: '/careers/', layout: 'full-flush' },
  { path: '/who-we-are/our-team/', layout: 'full-fluid' },
];

const cases = [
  { width: 390, size: 114, icon: 36, over: 65, side: 'end', gutter: 20 },
  { width: 767, size: 114, icon: 36, over: 65, side: 'end', gutter: 24 },
  { width: 768, size: 164, icon: 56, over: 70, side: 'start', gutter: 24 },
  { width: 1024, size: 164, icon: 56, over: 70, side: 'start', gutter: 24 },
  { width: 1440, size: 164, icon: 56, over: 70, side: 'start', gutter: 24 },
] as const;

for (const { width, size, icon, over, side, gutter } of cases) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });

    for (const { path, layout } of bands) {
      test(`the Join us disc on ${path} is ${size}px at the ${side}, ${over}px over the photo`, async ({ page }) => {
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
        expect(b.disc.width).toBeCloseTo(size, 0);
        expect(b.disc.height).toBeCloseTo(size, 0);
        expect(b.img.bottom - b.disc.top).toBeCloseTo(over, 0);
        if (side === 'end') expect(b.content.right - b.disc.right).toBeCloseTo(0, 0);
        else expect(b.disc.left - b.content.left).toBeCloseTo(gutter, 0);
        expect(b.svg.width).toBeCloseTo(icon, 0);
        expect(b.svg.left + b.svg.width / 2).toBeCloseTo(b.disc.left + size / 2, 0);
        expect(b.svg.top + b.svg.height / 2).toBeCloseTo(b.disc.top + size / 2, 0);
      });
    }
  });
}
