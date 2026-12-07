import { expect, test } from '@playwright/test';

// An open role's side column follows live's order (#342): its groups one
// under another, and on phones the description under the side column.
// Spacing follows Tailwind's standard steps (ADR-0015), so only the order is
// checked.
const widths = [
  { width: 1440, descriptionBelow: false },
  { width: 390, descriptionBelow: true },
];

for (const { width, descriptionBelow } of widths) {
  test(`an open role's side column groups stack as live's at ${width}px (#342)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');

    const sections = page.locator('[data-sidebar] > section');
    const first = (await sections.nth(0).boundingBox())!;
    const second = (await sections.nth(1).boundingBox())!;
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);

    if (descriptionBelow) {
      const side = (await page.locator('[data-sidebar]').boundingBox())!;
      const body = (await page.locator('[data-role-body]').boundingBox())!;
      expect(body.y).toBeGreaterThanOrEqual(side.y + side.height);
    }
  });
}
