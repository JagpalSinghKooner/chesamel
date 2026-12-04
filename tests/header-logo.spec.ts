import { test, expect } from '@playwright/test';

// The header logo at live's size and place (#271). Live, measured with
// `node scripts/measure-live/measure.mjs /what-we-do/`: `img 80,28 160x46` at
// 1440px and `img 20,19 120x35` at 390px. Live sizes it by width (120.00 x
// 34.81 at 390), so the height is checked to within a pixel.
const cases = [
  { width: 1440, x: 80, y: 28, w: 160, h: 46 },
  { width: 390, x: 20, y: 19, w: 120, h: 35 },
];

for (const path of ['/what-we-do/', '/contact/', '/']) {
  for (const c of cases) {
    test(`${path} header logo is ${c.w}x${c.h} at ${c.x},${c.y} at ${c.width}px`, async ({ page }) => {
      await page.setViewportSize({ width: c.width, height: 900 });
      await page.goto(path);
      const box = await page.locator('[data-header] a[aria-label="Chesamel home"] svg:visible').boundingBox();
      expect(box).not.toBeNull();
      expect(Math.abs(box!.width - c.w)).toBeLessThanOrEqual(1);
      expect(Math.abs(box!.height - c.h)).toBeLessThanOrEqual(1);
      expect(Math.abs(box!.x - c.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(box!.y - c.y)).toBeLessThanOrEqual(1);
    });
  }
}

test('the header stays live\'s height with the bigger logo', async ({ page }) => {
  for (const [width, height] of [[1440, 103], [390, 73]]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/what-we-do/');
    const box = await page.locator('[data-header]').boundingBox();
    expect(box!.height).toBe(height);
  }
});
