import { expect, test } from '@playwright/test';

// #562: Our Team's intro from 1024px, as live's. Read on chesamel.com with a
// Playwright read of /who-we-are/our-team/ at 1024, 1248, 1300, 1407, 1408
// and 1440px, 7 Dec 2026: the heading and text are a wrapping flex row
// (`flex-wrap: wrap; align-items: center`), the heading `flex: 0 1 48%` and
// the text `0 1 47%` of the row, 5vw apart up to 64px both ways. Narrower
// than 1280px of row the text wraps 5vw (up to 64px) under the heading
// (51.2px at 1024px, 62.4px at 1248px, 64px at 1300px); at 1280px of row
// (1440px wide) they sit side by side 64px apart, centred on each other.
// Our gutter is 24px where live's is 5vw (#85), so our row is 1280px wide
// from 1328px, where live's is from 1408px.

async function intro(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const h = document.querySelector('[data-team-directory] h2')!;
    const p = h.nextElementSibling!;
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, mid: (r.top + r.bottom) / 2 };
    };
    return { h: box(h), p: box(p), row: box(h.parentElement!) };
  });
}

for (const width of [1024, 1248, 1300]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });

    test('Our Team intro text wraps 5vw (up to 64px) under a 48% heading', async ({ page }) => {
      await page.goto('/who-we-are/our-team/');
      const { h, p, row } = await intro(page);
      expect(p.top - h.bottom).toBeCloseTo(Math.min(width * 0.05, 64), 0);
      expect(p.left).toBeCloseTo(h.left, 0);
      expect(h.width).toBeCloseTo(row.width * 0.48, 0);
      expect(p.width).toBeCloseTo(row.width * 0.47, 0);
    });
  });
}

test.describe('at 1440px', () => {
  test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

  test('Our Team intro puts its text beside the heading, 64px apart and centred', async ({ page }) => {
    await page.goto('/who-we-are/our-team/');
    const { h, p, row } = await intro(page);
    expect(row.width).toBeCloseTo(1280, 0);
    expect(h.left).toBeCloseTo(80, 0);
    expect(p.left).toBeCloseTo(758.4, 0);
    expect(p.left - h.right).toBeCloseTo(64, 0);
    expect(p.mid).toBeCloseTo(h.mid, 0);
  });
});
