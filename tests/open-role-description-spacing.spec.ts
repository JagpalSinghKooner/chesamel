import { expect, test } from '@playwright/test';

// An open role's description spaces its paragraphs and list items as live's
// (#359). Live's values, from `node scripts/measure-live/measure.mjs
// /careers/account-director/` on 4 Dec 2026, the same at 1440px and 390px:
// each paragraph has 25px under it and each list item but a list's last 28px,
// nothing above either, so a paragraph after a list starts right under it.
const gap = async (above: import('@playwright/test').Locator, below: import('@playwright/test').Locator) => {
  const a = (await above.boundingBox())!;
  const b = (await below.boundingBox())!;
  return Math.round(b.y - (a.y + a.height));
};

for (const width of [1440, 390]) {
  test(`an open role's description spaces paragraphs and list items as live's at ${width}px (#359)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');
    const body = page.locator('.role-body');
    const paragraph = (text: string) => body.locator('p', { hasText: text });
    const items = body.locator('ul').first().locator('li');

    // Paragraph to paragraph, and paragraph to the list under it: 25px.
    expect(await gap(paragraph('We are looking for an experienced'), paragraph('You will understand'))).toBe(25);
    expect(await gap(paragraph('Client relationships and account strategy'), items.first())).toBe(25);
    // List item to list item: 28px.
    expect(await gap(items.nth(0), items.nth(1))).toBe(28);
    expect(await gap(items.nth(2), items.nth(3))).toBe(28);
    // The list's last item to the next paragraph: nothing between.
    expect(await gap(items.last(), body.locator('p', { hasText: /^Existing-client growth$/ }))).toBe(0);
  });
}

test('a Blog Post keeps its own body spacing (#359)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/flex-index-flexible-workforce-planning/');
  const blocks = page.locator('.blog-body > p');
  expect(await gap(blocks.nth(0), blocks.nth(1))).toBe(20);
});
