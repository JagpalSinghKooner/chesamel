import { expect, test } from '@playwright/test';

// #668: below 768px a Pillar's "Start with an Exploratory Assessment" shows its
// photo above the text, as live (checked on chesamel.com, 7 Dec 2026, at 390px);
// Systango's partnership keeps its photo under the text below 768px. From
// 768px (#759: live's ~782px, `measure.mjs --widths=782,800,1000,1023
// /services/digital-transformation/`, 7 Dec 2026) the Pillar's photo sits
// beside the text, at the end, and (#861: live's text moves beside its photo
// between 781px and 782px, `measure.mjs --widths=781,782
// /systango-partnership/`, 7 Dec 2026) Systango's beside it, at the start.
const heading = 'Start with an Exploratory Assessment';
const pillars = [
  '/services/digital-transformation/',
  '/services/hybrid-workforce/',
  '/services/marketing-engine/',
  '/services/investment-impact-transformation/',
];

// The band's top, the photo's box and the heading's box, read in one frame.
async function boxes(page: import('@playwright/test').Page, name: string | null) {
  return page.evaluate((name) => {
    const section = name
      ? [...document.querySelectorAll('section[data-component="section-intro"]')].find((s) =>
          [...s.querySelectorAll('h2')].some((h) => (h.textContent ?? '').replace(/\s+/g, ' ').trim() === name),
        )
      : document.querySelector('section[data-component="section-intro"]:has(img)');
    const img = section?.querySelector(':scope > div > img');
    const h2 = section?.querySelector('h2');
    if (!section || !img || !h2) return null;
    const band = section.getBoundingClientRect();
    const top = band.top;
    const photo = img.getBoundingClientRect();
    const h = h2.getBoundingClientRect();
    return {
      photoTop: photo.top - top,
      photoBottom: photo.bottom - top,
      photoLeft: photo.left,
      photoRight: photo.right,
      headingTop: h.top - top,
      headingLeft: h.left,
      headingRight: h.right,
      sectionHeight: band.height,
    };
  }, name);
}

for (const width of [390, 767, 768, 1023]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    if (width < 768) {
      for (const path of pillars) {
        test(`${path} "${heading}" shows its photo above the text`, async ({ page }) => {
          await page.goto(path);
          const b = await boxes(page, heading);
          expect(b, `no "${heading}" band with a photo`).not.toBeNull();
          // The photo opens the band, the heading below it.
          expect(b!.photoTop).toBeCloseTo(0, 0);
          expect(b!.headingTop).toBeGreaterThan(b!.photoBottom);
        });
      }

      test(`/systango-partnership/ keeps its photo under the text`, async ({ page }) => {
        await page.goto('/systango-partnership/');
        const b = await boxes(page, null);
        expect(b, 'no intro band with a photo').not.toBeNull();
        expect(b!.headingTop).toBeLessThan(b!.photoTop);
      });
    }
  });
}

for (const width of [768, 1023, 1024, 1440]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    test(`/systango-partnership/ keeps its photo beside the text, at the start`, async ({ page }) => {
      await page.goto('/systango-partnership/');
      const b = await boxes(page, null);
      expect(b, 'no intro band with a photo').not.toBeNull();
      // Level with the band's top, before the text, and as tall as the band.
      expect(b!.photoTop).toBeCloseTo(0, 0);
      expect(b!.photoRight).toBeLessThanOrEqual(b!.headingLeft);
      expect(b!.photoBottom).toBeCloseTo(b!.sectionHeight, 0);
    });
  });
}

for (const width of [768, 1023, 1440]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    for (const path of pillars) {
      test(`${path} "${heading}" keeps its photo beside the text, at the end`, async ({ page }) => {
        await page.goto(path);
        const b = await boxes(page, heading);
        expect(b, `no "${heading}" band with a photo`).not.toBeNull();
        // Level with the band's top, after the text, and as tall as the band.
        expect(b!.photoTop).toBeCloseTo(0, 0);
        expect(b!.photoLeft).toBeGreaterThanOrEqual(b!.headingRight);
        expect(b!.photoBottom).toBeCloseTo(b!.sectionHeight, 0);
      });
    }
  });
}
