import { test, expect } from '@playwright/test';

// Ticket 438: the Team Member card's icon buttons keep our rest and hover
// colours (ADR-0008 R2), since live's white glyph on Indigo at 20% measured
// 1.36:1 against its box where the box sits over the photo's light backdrop
// (tests/team-icon-contrast-live.spec.ts, run by hand), under WCAG 1.4.11's
// 3:1. At rest: an Indigo glyph on Indigo at 20% over the page, opaque since
// ticket 519 so a dark photo never shows through. Hovered: a white glyph on
// solid Indigo.

test.describe('Team Member icon buttons', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/who-we-are/our-team/');
  });

  for (const which of ['linkedin', 'email'] as const) {
    test(`the ${which} button keeps our colours at rest and on hover`, async ({ page }) => {
      const photo = page.locator('[data-component="team-card"] [data-team-photo]').filter({ visible: true }).first();
      await photo.scrollIntoViewIfNeeded();
      const button = photo.locator(which === 'linkedin' ? 'a[href*="linkedin"]' : 'a[href^="mailto:"]');
      const glyph = button.locator('svg');

      await expect(button).toHaveCSS('background-color', 'rgb(219, 209, 247)');
      await expect(button).toHaveCSS('color', 'rgb(115, 66, 255)');
      await expect(glyph).toHaveCSS('color', 'rgb(115, 66, 255)');

      await button.hover();
      await expect(button).toHaveCSS('background-color', 'rgb(115, 66, 255)');
      await expect(button).toHaveCSS('color', 'rgb(255, 255, 255)');
      await expect(glyph).toHaveCSS('color', 'rgb(255, 255, 255)');
    });
  }
});
