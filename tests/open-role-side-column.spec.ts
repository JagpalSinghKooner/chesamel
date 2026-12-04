import { expect, test } from '@playwright/test';

// An open role's side column copies live's spacing and opening text (#358).
// Live's values, from `node scripts/measure-live/measure.mjs
// /careers/account-director/` on 4 Dec 2026: each "/ …" heading has a 16px
// bottom margin, and "/ about the job"'s opening is 14.61px/23.37px on phones
// and 16px/25.6px at 1440px.
const widths = [
  { width: 1440, size: 16, lineHeight: 25.6 },
  { width: 390, size: 14.61, lineHeight: 23.37 },
];

for (const { width, size, lineHeight } of widths) {
  test(`an open role's side column headings sit 16px above their text, the opening as live's at ${width}px (#358)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');

    for (const id of ['about-the-job', 'get-started']) {
      const heading = (await page.locator(`#${id}`).boundingBox())!;
      const next = (await page.locator(`#${id} + *`).boundingBox())!;
      expect(Math.round(next.y - (heading.y + heading.height))).toBe(16);
    }

    const opening = page.locator('#about-the-job + p');
    const style = await opening.evaluate((el) => {
      const s = getComputedStyle(el);
      return { size: parseFloat(s.fontSize), lineHeight: parseFloat(s.lineHeight) };
    });
    expect(style.size).toBeCloseTo(size, 1);
    expect(style.lineHeight).toBeCloseTo(lineHeight, 1);
  });
}
