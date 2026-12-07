import { test, expect } from '@playwright/test';

// Ticket 567 (follow-up from #366, part of #72): Izaac Nicholas Chong's role
// in the "+ Join us" strip's hover caption reads live's "/ Client Services
// Director – Growth", with an en dash (`node scripts/measure-live/text.mjs
// /who-we-are/` printed `[hidden] P: / Client Services Director – Growth`,
// 7 Dec 2026). The caption is hidden until the photo is hovered.

test.use({ reducedMotion: 'reduce' });

for (const path of ['/who-we-are/', '/who-we-are/network/']) {
  test(`${path} Join us caption gives Izaac's role with live's en dash, shown only on hover`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    const strip = page.locator('[data-component="section-join-us"]');
    const photo = strip
      .locator('[data-join-us-photo]:not([aria-hidden] *)')
      .filter({ has: page.locator('h3', { hasText: 'Izaac Nicholas Chong' }) })
      .first();
    const caption = photo.locator('[data-join-us-caption]');
    await expect(caption.locator('p')).toHaveText('/ Client Services Director – Growth');

    await photo.scrollIntoViewIfNeeded();
    await expect(caption).toHaveCSS('opacity', '0');
    await photo.hover();
    await expect(caption).toHaveCSS('opacity', '1');
  });
}
