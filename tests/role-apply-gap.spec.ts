import { test, expect } from '@playwright/test';

// An open role's Apply button sits as far under "/ get started now" as live's
// (ticket 384), a gap that grows with the window. Live, measured with
// `node scripts/measure-live/measure.mjs --widths=390,768,1024,1100,1248,1280,1440,1600 /careers/account-director/`
// on 5 Dec 2026: the button's top 43, 45, 50, 51, 55, 56, 59 and 62px under
// the heading's top. Ours stays within 1px of each.
const cases = [
  { width: 390, live: 43 },
  { width: 768, live: 45 },
  { width: 1024, live: 50 },
  { width: 1100, live: 51 },
  { width: 1248, live: 55 },
  { width: 1280, live: 56 },
  { width: 1440, live: 59 },
  { width: 1600, live: 62 },
];

for (const c of cases) {
  test(`an open role's Apply button sits ${c.live}px (±1) under "/ get started now" at ${c.width}px, as live's`, async ({ page }) => {
    await page.setViewportSize({ width: c.width, height: 900 });
    await page.goto('/careers/account-director/');
    const heading = await page.locator('#get-started').boundingBox();
    const button = await page.locator('[aria-labelledby="get-started"] a').first().boundingBox();
    expect(Math.abs(button!.y - heading!.y - c.live)).toBeLessThanOrEqual(1);
  });
}
