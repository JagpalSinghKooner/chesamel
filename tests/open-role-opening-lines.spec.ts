import { expect, test } from '@playwright/test';

// Every open role's "/ about the job" opening wraps to as many lines as live's
// (#407). Live's line counts, from `node scripts/measure-live/measure.mjs` on
// the four roles on 6 Dec 2026: the opening's height is the next side column
// heading's top less the opening's top less the 40px (phones) or 60px (1440px)
// between groups, divided by live's line height (23.37px on phones, 25.6px at
// 1440px). #385's test checks Account Director's words; this one checks every
// role's lines, so a change to the excerpt, the size or the column's width
// that moves any of them shows.
const roles = [
  { path: '/careers/account-director/', phone: 9, wide: 9 },
  { path: '/careers/account-based-marketing-manager-abm/', phone: 10, wide: 10 },
  { path: '/careers/client-services-social-media-programme-manager/', phone: 8, wide: 8 },
  { path: '/careers/social-media-project-manager-emea/', phone: 8, wide: 8 },
];

test.use({ reducedMotion: 'reduce' });

for (const { path, phone, wide } of roles) {
  for (const { width, lineHeight, lines } of [
    { width: 390, lineHeight: 23.37, lines: phone },
    { width: 1440, lineHeight: 25.6, lines: wide },
  ]) {
    test(`${path} opening wraps to live's ${lines} lines at ${width}px (#407)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);

      const box = (await page.locator('#about-the-job + p').boundingBox())!;
      expect(Math.round(box.height / lineHeight)).toBe(lines);
    });
  }
}
