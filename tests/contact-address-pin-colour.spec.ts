// Contact's London band: the address row's map pin is Indigo, as live's
// (#1069, from `shots.mjs /contact/` and
// `compare.py` at 1440 and 390: live's pin is Indigo, the theme's emphasis
// colour, rgb(115 66 255)).
import { test, expect } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

for (const width of [390, 1440]) {
  test(`the London pin is Indigo at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/contact/');
    const row = page.locator('[data-office="UK"] [data-office-address]');
    await row.scrollIntoViewIfNeeded();
    const pin = await row.locator('[data-icon]').evaluate((el) => getComputedStyle(el).color);
    expect(pin).toBe('rgb(115, 66, 255)');
  });
}
