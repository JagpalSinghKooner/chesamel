import { expect, test } from '@playwright/test';

// The text after an open role's description heading starts as far under it as
// live's (#412). Live's values, from `node scripts/measure-live/measure.mjs
// /careers/account-director/` (and `--widths=600,768,1024,1280,1920,2560`) on
// 6 Dec 2026: "About Chesamel" at y 415 with a 57.2px line, the next paragraph
// at y 531 at 1440px (59px under the line); y 1112, a 49.04px line, the
// paragraph at y 1199 at 390px (38px); y 415, 57.2px, y 542 at 2560px (70px).
// That is the heading's 30px margin plus live's 2vw padding, up to 40px. A
// list after a heading starts as far under it: "Key Responsibilities" on
// /careers/account-based-marketing-manager-abm/, y 1172 and its first item
// y 1288 at 1440px; two lines (98.08px), y 1881 and y 2017 at 390px.

const cases = [
  { width: 390, gap: 38 },
  { width: 1440, gap: 59 },
  { width: 2560, gap: 70 },
];

const pages = [
  { path: '/careers/account-director/', heading: 'About Chesamel', next: 'P' },
  { path: '/careers/account-based-marketing-manager-abm/', heading: 'Key Responsibilities', next: 'UL' },
];

for (const { path, heading, next } of pages) {
  for (const { width, gap } of cases) {
    test(`an open role's ${next === 'UL' ? 'list' : 'text'} starts ${gap}px under "${heading}" at ${width}px (#412)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const h2 = page.locator('.role-body h2', { hasText: heading });
      // From the bottom of the heading's text (its box less its padding) to the
      // top of what follows, read in one frame.
      const measured = await h2.evaluate((h) => {
        const after = h.nextElementSibling!;
        const box = h.getBoundingClientRect();
        const pad = parseFloat(getComputedStyle(h).paddingBottom);
        return { tag: after.tagName, gap: after.getBoundingClientRect().top - (box.bottom - pad) };
      });
      expect(measured.tag).toBe(next);
      expect(Math.abs(measured.gap - gap)).toBeLessThanOrEqual(1);
    });
  }
}
