import { test, expect } from '@playwright/test';

// Above 1600px an open role's Apply button stops moving down at live's 67px
// under "/ get started now" (ticket 408). Live, measured with
// `node scripts/measure-live/measure.mjs --widths=1700,1750,1800,1820,1840,1920,2200,2560 /careers/account-director/`
// on 5 Dec 2026: the button's top 64, 65, 66, 67, 67, 67, 67 and 67px under
// the heading's top. Ours stays within 1px of each.
const cases = [
  { width: 1700, live: 64 },
  { width: 1750, live: 65 },
  { width: 1800, live: 66 },
  { width: 1820, live: 67 },
  { width: 1840, live: 67 },
  { width: 1920, live: 67 },
  { width: 2200, live: 67 },
  { width: 2560, live: 67 },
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
