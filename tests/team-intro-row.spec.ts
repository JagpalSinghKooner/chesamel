import { expect, test } from '@playwright/test';

// #562: Our Team's intro from 1024px, as live's (a Playwright read of
// /who-we-are/our-team/ at 1024, 1248, 1300 and 1440px, 7 Dec 2026): the
// heading and text are a wrapping flex row (`flex-wrap: wrap; align-items:
// center`). Narrower, the text wraps under the heading; side by side, they
// are centred on each other. Live's row goes side by side from a 1328px
// screen, where its 1280px column is full. #754 (ADR-0015): structure
// follows live at each Tailwind breakpoint, so here the text is under the
// heading at 1024 and 1280px (live's too) and beside it from 1536px, the
// first breakpoint past 1328px.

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

for (const width of [1024, 1280]) {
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

test.describe('at 1536px', () => {
  test.use({ viewport: { width: 1536, height: 900 }, reducedMotion: 'reduce' });

  test('Our Team intro puts its text beside the heading, centred on it', async ({ page }) => {
    await page.goto('/who-we-are/our-team/');
    const { h, p } = await intro(page);
    expect(p.left).toBeGreaterThanOrEqual(h.right);
    expect(Math.abs(p.mid - h.mid)).toBeLessThanOrEqual(1);
  });
});
