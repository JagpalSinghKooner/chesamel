// Ticket 425: live's Our Approach band (/who-we-are/) ends with its slider's
// arrow buttons. The space under them follows Tailwind's steps (ADR-0015), so
// only the buttons' place at the band's end is checked.
import { expect, test } from '@playwright/test';

for (const width of [1440, 390]) {
  test(`at ${width}px the band ends under the slider's buttons, as live's`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/who-we-are/');
    const band = page.locator('[data-component="section-cards"]', { hasText: 'Our Approach' });
    const slider = band.locator('[data-slider]');
    await slider.scrollIntoViewIfNeeded();
    await expect(slider).toHaveAttribute('data-ready', '');
    await expect(slider.getByRole('button', { name: 'Next' })).toBeVisible();
    // Both boxes from one frame.
    const inside = await band.evaluate((b) => {
      const next = b.querySelector('[data-carousel-next]')!.getBoundingClientRect();
      return next.bottom <= b.getBoundingClientRect().bottom;
    });
    expect(inside).toBe(true);
  });
}
