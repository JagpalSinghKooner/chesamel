import { expect, test, type Locator } from '@playwright/test';

// An open role's description spaces its paragraphs and list items as live's
// (#386). Live's values, from `node scripts/measure-live/measure.mjs
// /careers/account-director/` on 5 Dec 2026, the same at 1440px and 390px: a
// paragraph 25px above what follows it (mb 25px) and list items 28px apart
// (mb 28px). A Blog Post's body keeps its own 20px and 8px.

async function gap(above: Locator, below: Locator) {
  const a = (await above.boundingBox())!;
  const b = (await below.boundingBox())!;
  return Math.round(b.y - (a.y + a.height));
}

for (const width of [1440, 390]) {
  test(`an open role's paragraphs sit 25px apart and its list items 28px at ${width}px (#386)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');
    const body = page.locator('.role-body');

    const paragraphs = body.locator(':scope > p');
    expect(await gap(paragraphs.nth(0), paragraphs.nth(1))).toBe(25);

    // "Client relationships and account strategy", then its list.
    const lead = body.locator(':scope > p', { hasText: 'Client relationships and account strategy' });
    const list = body.locator(':scope > ul').first();
    expect(await gap(lead, list)).toBe(25);

    const items = list.locator(':scope > li');
    expect(await gap(items.nth(0), items.nth(1))).toBe(28);
    expect(await gap(items.nth(1), items.nth(2))).toBe(28);
  });
}

test("a Blog Post's body keeps its own paragraph spacing (#386)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/flex-index-flexible-workforce-planning/');
  const paragraphs = page.locator('[data-blog-body] > p');
  const pairs = await paragraphs.count();
  let checked = false;
  for (let i = 0; i + 1 < pairs; i++) {
    const next = paragraphs.nth(i + 1);
    // Only two paragraphs that follow each other directly.
    const adjacent = await paragraphs.nth(i).evaluate((p, n) => p.nextElementSibling === n, await next.elementHandle());
    if (!adjacent) continue;
    expect(await gap(paragraphs.nth(i), next)).toBe(20);
    checked = true;
    break;
  }
  expect(checked).toBe(true);
});
