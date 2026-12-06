import { expect, test, type Locator } from '@playwright/test';

// An open role's description paragraph after a list sits right under it, as
// live's (#411). Live's values, from `node scripts/measure-live/measure.mjs
// /careers/account-director/` on 5 Dec 2026: the list's last item mb 0px and
// "Existing-client growth" mt 0px, starting where the list ends, at 1440px and
// 390px (ours had 20px).

async function gap(above: Locator, below: Locator) {
  const a = (await above.boundingBox())!;
  const b = (await below.boundingBox())!;
  return Math.round(b.y - (a.y + a.height));
}

for (const width of [1440, 390]) {
  test(`an open role's paragraph after a list sits right under it at ${width}px (#411)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');
    const body = page.locator('.role-body');

    const after = body.locator(':scope > p', { hasText: /^Existing-client growth$/ });
    const list = after.locator('xpath=preceding-sibling::*[1]');
    expect(await list.evaluate((el) => el.tagName)).toBe('UL');
    expect(await gap(list, after)).toBe(0);

    // What follows that paragraph keeps its 25px (#386).
    const next = after.locator('xpath=following-sibling::*[1]');
    expect(await gap(after, next)).toBe(25);
  });
}
