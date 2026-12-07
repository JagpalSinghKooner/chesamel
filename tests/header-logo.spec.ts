import { test, expect } from '@playwright/test';

// The header logo shows inside the header, at the left of its row (#271).

for (const path of ['/what-we-do/', '/contact/', '/']) {
  for (const width of [1440, 390]) {
    test(`${path} header logo shows inside the header at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const box = await page.locator('[data-header] a[aria-label="Chesamel home"] svg:visible').boundingBox();
      const header = await page.locator('[data-header]').boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThan(0);
      expect(box!.height).toBeGreaterThan(0);
      expect(box!.x).toBeGreaterThanOrEqual(header!.x);
      expect(box!.x + box!.width).toBeLessThanOrEqual(header!.x + width / 2);
      expect(box!.y).toBeGreaterThanOrEqual(header!.y);
      expect(box!.y + box!.height).toBeLessThanOrEqual(header!.y + header!.height);
    });
  }
}
