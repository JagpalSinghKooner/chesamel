import { test, expect } from '@playwright/test';

// Ticket 565: Contact shows its four Office cards at every width. Their
// sizes follow Tailwind's steps (ADR-0015), so none is checked here.

test.use({ reducedMotion: 'reduce' });

for (const width of [1440, 390]) {
  test(`Contact shows four Office cards at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/contact/');
    await expect(page.locator('[data-component="office-card"]')).toHaveCount(4);
  });
}
