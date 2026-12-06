import { expect, test } from '@playwright/test';

// The text after an open role's description heading starts as far under it as
// live's (#412). Live's values, from `node scripts/measure-live/measure.mjs
// /careers/account-director/` (and `--widths=600,768,1024,1280,1920,2560`) on
// 6 Dec 2026: "About Chesamel" at y 415 with a 57.2px line, the next paragraph
// at y 531 at 1440px (59px under the line); y 1112, a 49.04px line, the
// paragraph at y 1199 at 390px (38px); y 415, 57.2px, y 542 at 2560px (70px).
// That is the heading's 30px margin plus live's 2vw padding, up to 40px.

const cases = [
  { width: 390, gap: 38 },
  { width: 1440, gap: 59 },
  { width: 2560, gap: 70 },
];

for (const { width, gap } of cases) {
  test(`an open role's text starts ${gap}px under a description heading at ${width}px (#412)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');
    const heading = page.locator('.role-body h2', { hasText: 'About Chesamel' });
    const measured = await heading.evaluate((h) => {
      const next = h.nextElementSibling!;
      const line = parseFloat(getComputedStyle(h).lineHeight);
      return {
        tag: next.tagName,
        gap: next.getBoundingClientRect().top - (h.getBoundingClientRect().top + line),
      };
    });
    expect(measured.tag).toBe('P');
    expect(Math.abs(measured.gap - gap)).toBeLessThanOrEqual(1);
  });
}
