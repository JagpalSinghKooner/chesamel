import { expect, test, type Locator } from '@playwright/test';

// An open role's description spaces its paragraphs and list items as live's
// (#386). Live's values, from `node scripts/measure-live/measure.mjs
// /careers/account-director/` on 5 Dec 2026, the same at 1440px and 390px: a
// paragraph 25px above what follows it (mb 25px) and list items 28px apart
// (mb 28px). A Blog Post's body paragraphs sit 25px apart too, as live's
// (#523: `measure.mjs /what-can-programmatic-marketing-do-for-your-business/
// /flex-index-flexible-workforce-planning/` on 6 Dec 2026, p mt 25px mb 25px
// at 1440px and 390px, and "Reading your score" 25px above its list).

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

for (const width of [1440, 390]) {
  test(`a Blog Post's body paragraphs sit 25px apart at ${width}px, as live's (#523)`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/flex-index-flexible-workforce-planning/');
    // Read every gap in one frame: each paragraph to what follows it, and
    // what precedes each paragraph, skipping headings (their own spacing).
    const gaps = await page.locator('[data-blog-body]').evaluate((body) => {
      const out: { pair: string; gap: number }[] = [];
      const kids = [...body.children];
      for (let i = 0; i + 1 < kids.length; i++) {
        const a = kids[i];
        const b = kids[i + 1];
        if (/^H\d$/.test(a.tagName) || /^H\d$/.test(b.tagName)) continue;
        if (a.tagName !== 'P' && b.tagName !== 'P') continue;
        out.push({ pair: `${a.tagName}+${b.tagName}`, gap: Math.round(b.getBoundingClientRect().top - a.getBoundingClientRect().bottom) });
      }
      return out;
    });
    expect(gaps.some((g) => g.pair === 'P+P')).toBe(true);
    expect(gaps.some((g) => g.pair === 'P+UL')).toBe(true);
    for (const g of gaps) expect(g, g.pair).toEqual({ pair: g.pair, gap: 25 });
  });
}
