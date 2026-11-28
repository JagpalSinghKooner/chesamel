import { test, expect } from '@playwright/test';
import { pages } from './pages';

// ADR-0007: every page has one <h1>, and no heading skips a level on the way
// down (an h2 may follow an h4; an h4 may not follow an h2).
for (const path of pages) {
  test(`${path} has one h1 and no skipped heading levels`, async ({ page }) => {
    await page.goto(path);
    const headings = await page
      .locator('h1, h2, h3, h4, h5, h6')
      .evaluateAll((els) => els.map((e) => ({ level: Number(e.tagName[1]), text: (e.textContent ?? '').trim() })));
    expect(headings.filter((h) => h.level === 1), 'one h1').toHaveLength(1);
    const skips: string[] = [];
    headings.forEach((h, i) => {
      const previous = i === 0 ? 0 : headings[i - 1].level;
      if (h.level > previous + 1) skips.push(`h${previous} then h${h.level}: "${h.text}"`);
    });
    expect(skips).toEqual([]);
  });
}
