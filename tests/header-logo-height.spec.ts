import { test, expect } from '@playwright/test';

// The header logo keeps live's proportions (#492). Live's logo is
// chesamel-logo-white.svg, width="162" height="47" viewBox="0 0 162 47",
// drawn `block w-full h-auto`, so its height is its width × 47 / 162. Ours
// drew the same paths in a 161.447 × 46.258 frame, a touch shorter.
const svg = '[data-header] [data-logo="lockup"] svg';

for (const width of [390, 1024, 1440]) {
  test(`header logo at ${width}px: live's 162 × 47 proportions`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/contact/');
    const box = await page.locator(svg).evaluate((e) => {
      const r = e.getBoundingClientRect();
      return { w: r.width, h: r.height };
    });
    expect(box.h).toBeCloseTo((box.w * 47) / 162, 1);
  });
}
