import { expect, test } from '@playwright/test';

// An open role's page places its title and side column as live's (#342).
// Live's values, from `node scripts/measure-live/measure.mjs
// /careers/account-director/` on 4 Dec 2026: the title's top 284px down the
// page (172px on phones), 181px (99px) under the header; the side column's
// groups 60px apart (40px on phones), and on phones the description 60px
// under the side column.
const widths = [
  { width: 1440, title: 284, groups: 60 },
  { width: 390, title: 172, groups: 40, description: 60 },
];

for (const { width, title, groups, description } of widths) {
  test(`an open role's title and side column sit as live's at ${width}px (#342)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');
    expect(Math.round((await page.locator('h1').boundingBox())!.y)).toBe(title);

    const sections = page.locator('[data-sidebar] > section');
    const first = (await sections.nth(0).boundingBox())!;
    const second = (await sections.nth(1).boundingBox())!;
    expect(Math.round(second.y - (first.y + first.height))).toBe(groups);

    if (description !== undefined) {
      const side = (await page.locator('[data-sidebar]').boundingBox())!;
      const body = (await page.locator('.role-body').boundingBox())!;
      expect(Math.round(body.y - (side.y + side.height))).toBe(description);
    }
  });
}

test('an Insight keeps its own title place and side column (#342)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/flex-index-flexible-workforce-planning/');
  // Live's Blog Post title is 276px down the page (#44, #65).
  expect(Math.round((await page.locator('h1').boundingBox())!.y)).toBe(276);
});
