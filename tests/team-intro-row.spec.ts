import { expect, test } from '@playwright/test';

// #562: Our Team's intro from 1024px, as live's (a Playwright read of
// /who-we-are/our-team/ at 1024, 1248, 1300 and 1440px, 7 Dec 2026): the
// heading and text are a wrapping flex row (`flex-wrap: wrap; align-items:
// center`). Narrower, the text wraps under the heading; at 1440px they sit
// side by side, centred on each other.

async function intro(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const h = document.querySelector('[data-team-directory] h2')!;
    const p = h.nextElementSibling!;
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, mid: (r.top + r.bottom) / 2 };
    };
    return { h: box(h), p: box(p) };
  });
}

for (const width of [1024, 1248, 1300]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });

    test('Our Team intro text wraps under the heading', async ({ page }) => {
      await page.goto('/who-we-are/our-team/');
      const { h, p } = await intro(page);
      expect(p.top).toBeGreaterThanOrEqual(h.bottom);
      expect(Math.abs(p.left - h.left)).toBeLessThanOrEqual(1);
    });
  });
}

test.describe('at 1440px', () => {
  test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

  test('Our Team intro puts its text beside the heading, centred on it', async ({ page }) => {
    await page.goto('/who-we-are/our-team/');
    const { h, p } = await intro(page);
    expect(p.left).toBeGreaterThanOrEqual(h.right);
    expect(Math.abs(p.mid - h.mid)).toBeLessThanOrEqual(1);
  });
});
