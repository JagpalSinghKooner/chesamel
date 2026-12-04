import { expect, test } from '@playwright/test';

// The breadcrumb's steps copy live's spacing: 16px either side of an 8px
// slash (#368, measured with `scripts/measure-live/measure.mjs
// /insights/our-work/`: live's row gap 16px, widths 50,8,64,8,78).
for (const width of [1440, 390]) {
  test(`at ${width}px /insights/our-work/'s breadcrumb steps sit 16px either side of an 8px slash`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/insights/our-work/');
    const list = page.locator('[data-breadcrumb] ol').first();
    const boxes = await list.evaluate((ol) =>
      [...ol.children].map((li) => {
        const r = li.getBoundingClientRect();
        return { left: r.left, right: r.right, width: r.width, height: r.height, middle: r.top + r.height / 2, slash: li.getAttribute('data-slot') === 'breadcrumb-separator' };
      }),
    );
    expect(boxes.map((b) => b.slash)).toEqual([false, true, false, true, false]);
    for (const b of boxes.filter((b) => b.slash)) {
      // Live's slash is an 8 by 16 SVG centred on the 28px-tall steps.
      expect(Math.round(b.width)).toBe(8);
      expect(Math.round(b.height)).toBe(16);
      expect(Math.round(b.middle)).toBe(Math.round(boxes[0].middle));
    }
    for (let i = 1; i < boxes.length; i++) expect(Math.round(boxes[i].left - boxes[i - 1].right)).toBe(16);
  });
}
