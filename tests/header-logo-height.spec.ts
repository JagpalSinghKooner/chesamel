import { test, expect } from '@playwright/test';

// The header logo is as tall as live's (#492). Live's logo is
// chesamel-logo-white.svg, width="162" height="47" viewBox="0 0 162 47",
// drawn `block w-full h-auto`, so its height is its width × 47 / 162: at 390px
// it is 120 × 34.8125 (a Playwright probe of https://chesamel.com/contact/ on
// 6 Dec 2026). Ours drew the same paths in a 161.447 × 46.258 frame, 34.38px
// tall at 120px wide, which measure.mjs rounded to 34 against live's 35.
const svg = '[data-header] [data-logo="lockup"] svg';

for (const { width, logoWidth } of [
  { width: 390, logoWidth: 120 },
  { width: 1024, logoWidth: 101.376 },
  { width: 1440, logoWidth: 160 },
]) {
  test(`header logo at ${width}px: live's 162 × 47 proportions`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/contact/');
    const box = await page.locator(svg).evaluate((e) => {
      const r = e.getBoundingClientRect();
      return { w: r.width, h: r.height };
    });
    expect(box.w).toBeCloseTo(logoWidth, 1);
    expect(box.h).toBeCloseTo((box.w * 47) / 162, 1);
  });
}
