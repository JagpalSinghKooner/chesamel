import { expect, test } from '@playwright/test';

// A Case Study's body headings are spaced as live's (#525), as a Blog
// Post's (#455): 30px above and below, and padded 2vw at the bottom, up to
// 40px, as every live h2. Live's values, from `node
// scripts/measure-live/measure.mjs --widths=1440,390,1920
// /case-studies/the-founders-story-for-google-cloud/` on 6 Dec 2026: "The
// Challenge" mt 30px mb 30px at every width, and the paragraph after it 116px
// under the heading's top at 1440px (57.2px line + 28.8px padding + 30px).
const widths = [
  { width: 1440, padding: 28.8 },
  { width: 1920, padding: 38.4 },
  { width: 390, padding: 7.8 },
];

for (const { width, padding } of widths) {
  test(`a Case Study's body h2 sits 30px from the text around it at ${width}px (#525)`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/case-studies/the-founders-story-for-google-cloud/');
    const h2 = page.locator('[data-case-study-body] h2').filter({ hasText: 'The Challenge' });
    // Read the heading and the paragraph after it in one frame.
    const m = await h2.evaluate((el) => {
      const s = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      const after = el.nextElementSibling!.getBoundingClientRect();
      return {
        marginTop: parseFloat(s.marginTop),
        marginBottom: parseFloat(s.marginBottom),
        paddingBottom: parseFloat(s.paddingBottom),
        below: after.top - box.bottom,
      };
    });
    expect(m.marginTop).toBe(30);
    expect(m.marginBottom).toBe(30);
    expect(m.paddingBottom).toBeCloseTo(padding, 1);
    expect(Math.round(m.below)).toBe(30);
  });
}

// Live's first body heading has no space above it ("The Story" mt 0px), so
// at 1440px it sits level with the side column's "/ date" (both y 0 in the
// same `measure.mjs` output).
test("a Case Study's first body h2 sits level with the side column at 1440px (#525)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/case-studies/the-founders-story-for-google-cloud/');
  const h2 = page.locator('[data-case-study-body] h2').first();
  await expect(h2).toHaveText('The Story');
  const m = await h2.evaluate((el) => {
    const dt = document.querySelector('dt')!;
    return {
      marginTop: parseFloat(getComputedStyle(el).marginTop),
      offset: el.getBoundingClientRect().top - dt.getBoundingClientRect().top,
    };
  });
  expect(m.marginTop).toBe(0);
  expect(Math.round(m.offset)).toBe(0);
});
