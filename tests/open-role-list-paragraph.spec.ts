import { expect, test } from '@playwright/test';

// An open role's description paragraph after a list sits under it, as live's
// (#411), on /careers/account-director/: "Existing-client growth" follows the
// list, at 1440px and 390px.

for (const width of [1440, 390]) {
  test(`an open role's paragraph after a list sits under it at ${width}px (#411)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');
    const body = page.locator('[data-role-body]');

    const after = body.locator(':scope > p', { hasText: /^Existing-client growth$/ });
    const list = after.locator('xpath=preceding-sibling::*[1]');
    expect(await list.evaluate((el) => el.tagName)).toBe('UL');
    const a = (await list.boundingBox())!;
    const b = (await after.boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.height - 1);
  });
}
