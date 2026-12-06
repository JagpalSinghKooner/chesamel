// Ticket 425: live's Our Approach band (/who-we-are/) ends 158px under its
// arrow buttons at 1440px and 88px at 390px: its 150px and 80px of padding,
// plus 8px under the controls row.
import { expect, test } from '@playwright/test';

for (const [width, gap] of [
  [1440, 158],
  [390, 88],
] as const) {
  test(`at ${width}px the band ends ${gap}px under the slider's buttons, as live's`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/who-we-are/');
    const band = page.locator('[data-component="section-cards"]', { hasText: 'Our Approach' });
    const slider = band.locator('[data-slider]');
    await slider.scrollIntoViewIfNeeded();
    await expect(slider).toHaveAttribute('data-ready', '');
    await expect(slider.getByRole('button', { name: 'Next' })).toBeVisible();
    // Both boxes from one frame.
    const measured = await band.evaluate((b) => {
      const next = b.querySelector('[data-carousel-next]')!.getBoundingClientRect();
      return b.getBoundingClientRect().bottom - next.bottom;
    });
    expect(Math.round(measured)).toBe(gap);
  });
}
