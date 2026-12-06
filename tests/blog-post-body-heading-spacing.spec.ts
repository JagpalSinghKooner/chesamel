import { expect, test } from '@playwright/test';

// A Blog Post's body headings are spaced as live's (#455): 30px above and
// below, and padded 2vw at the bottom, up to 40px, as every live h2. Live's
// values, from `node scripts/measure-live/measure.mjs
// /what-can-programmatic-marketing-do-for-your-business/` (and
// `--widths=1920`) on 6 Dec 2026: "Does Programmatic Work?" mt 30px mb 30px,
// the paragraph before it 30px above (its mb 25px collapses into the 30px),
// and the paragraph after it 116px under the heading's top at 1440px
// (57.2px line + 28.8px padding + 30px) and 125px at 1920px.
const widths = [
  { width: 1440, padding: 28.8 },
  { width: 1920, padding: 38.4 },
  { width: 390, padding: 7.8 },
];

for (const { width, padding } of widths) {
  test(`a Blog Post's body h2 sits 30px from the text around it at ${width}px (#455)`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/what-can-programmatic-marketing-do-for-your-business/');
    const h2 = page.locator('[data-blog-body] h2').filter({ hasText: 'Does Programmatic Work?' });
    // Read the heading and its neighbours in one frame.
    const m = await h2.evaluate((el) => {
      const s = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      const before = el.previousElementSibling!.getBoundingClientRect();
      const after = el.nextElementSibling!.getBoundingClientRect();
      return {
        marginTop: parseFloat(s.marginTop),
        marginBottom: parseFloat(s.marginBottom),
        paddingBottom: parseFloat(s.paddingBottom),
        above: box.top - before.bottom,
        below: after.top - box.bottom,
      };
    });
    expect(m.marginTop).toBe(30);
    expect(m.marginBottom).toBe(30);
    expect(m.paddingBottom).toBeCloseTo(padding, 1);
    expect(Math.round(m.above)).toBe(30);
    expect(Math.round(m.below)).toBe(30);
  });
}
