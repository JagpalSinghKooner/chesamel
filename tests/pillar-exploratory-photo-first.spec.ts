import { expect, test } from '@playwright/test';

// #668: below 1024px a Pillar's "Start with an Exploratory Assessment" shows its
// photo above the text, as live. Read on chesamel.com with `node
// scripts/measure-live/measure.mjs /services/digital-transformation/
// /services/hybrid-workforce/ /systango-partnership/`, 7 Dec 2026, at 390px: a
// Pillar's `figure 0,0 390x466` and h2 `y 526` (the photo, then 60px, then the
// heading); Systango's partnership keeps its photo under the text (h2 `y 60`,
// `figure 20,654`). At 768px live's photo is first too (`figure 0,0 768x918`).
// From 1024px the photo sits beside the text, at the end.
const heading = 'Start with an Exploratory Assessment';
const pillars = [
  '/services/digital-transformation/',
  '/services/hybrid-workforce/',
  '/services/marketing-engine/',
  '/services/investment-impact-transformation/',
];

// The band's top, the photo's box and the heading's top, read in one frame.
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
    const top = section.getBoundingClientRect().top;
    const photo = img.getBoundingClientRect();
    return { photoTop: photo.top - top, photoBottom: photo.bottom - top, photoLeft: photo.left, headingTop: h2.getBoundingClientRect().top - top };
  }, name);
}

for (const width of [390, 768, 1023]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    for (const path of pillars) {
      test(`${path} "${heading}" shows its photo above the text`, async ({ page }) => {
        await page.goto(path);
        const b = await boxes(page, heading);
        expect(b, `no "${heading}" band with a photo`).not.toBeNull();
        expect(b!.photoTop).toBeCloseTo(0, 0);
        expect(b!.headingTop).toBeGreaterThan(b!.photoBottom);
        if (width === 390) {
          // Live's 466px photo, its 60px top padding, then the heading at y 526.
          // (At 768px live's photo grows, 918px, and from about 782px it sits
          // beside the text: a follow-up of #668, not checked here.)
          expect(b!.photoBottom - b!.photoTop).toBeCloseTo(466, 0);
          expect(b!.headingTop).toBeCloseTo(526, 0);
        }
      });
    }

    test(`/systango-partnership/ keeps its photo under the text`, async ({ page }) => {
      await page.goto('/systango-partnership/');
      const b = await boxes(page, null);
      expect(b, 'no intro band with a photo').not.toBeNull();
      expect(b!.headingTop).toBeLessThan(b!.photoTop);
    });
  });
}

test.describe('at 1440px', () => {
  test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  for (const path of pillars) {
    test(`${path} "${heading}" keeps its photo beside the text, at the end`, async ({ page }) => {
      await page.goto(path);
      const b = await boxes(page, heading);
      expect(b, `no "${heading}" band with a photo`).not.toBeNull();
      // Live's `figure 835,0 605x609` at 1440px.
      expect(b!.photoTop).toBeCloseTo(0, 0);
      expect(b!.photoLeft).toBeCloseTo(835, 0);
    });
  }
});
