import { expect, test } from '@playwright/test';

// The breadcrumb's steps sit in one row, a slash between each two, each slash
// centred on the steps, as live's (#368, `scripts/measure-live/measure.mjs
// /insights/our-work/`).
for (const width of [1440, 390]) {
  test(`at ${width}px /insights/our-work/'s breadcrumb steps sit in a row with a centred slash between each two`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/insights/our-work/');
    const list = page.locator('[data-breadcrumb] ol').first();
    const boxes = await list.evaluate((ol) =>
      [...ol.children].map((li) => {
        const r = li.getBoundingClientRect();
        return { left: r.left, right: r.right, middle: r.top + r.height / 2, slash: li.getAttribute('data-slot') === 'breadcrumb-separator' };
      }),
    );
    expect(boxes.map((b) => b.slash)).toEqual([false, true, false, true, false]);
    for (const b of boxes.filter((b) => b.slash)) {
      expect(Math.abs(b.middle - boxes[0].middle)).toBeLessThanOrEqual(1);
    }
    for (let i = 1; i < boxes.length; i++) expect(boxes[i].left).toBeGreaterThanOrEqual(boxes[i - 1].right);
  });
}
