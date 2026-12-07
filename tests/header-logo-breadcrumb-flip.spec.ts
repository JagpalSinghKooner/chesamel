import { test, expect } from '@playwright/test';

// The dark look's logo at the breadcrumb flip (#396, #395's Brief). Live swaps
// `dark-header` for `light-header` when the breadcrumb reaches the header, and
// its logo `img` (`transition: all 0.3s ease`) fades from white (`filter:
// none`) to pure black (`brightness(0)`) and back when scrolled above it
// (`motion.mjs --select=body /what-we-do/`, at 1440 and 390). This scrolls the
// real breadcrumb, where `header-logo-hover.spec.ts` sets the tone by hand.

const logo = '[data-header] [data-header-logo]';

for (const width of [1440, 390]) {
  test(`dark look at ${width}: the logo fades to black at the breadcrumb flip and back above it`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    // Normal motion: reduced motion would zero the logo's transition.
    await page.goto('/what-we-do/');
    // Keep the pointer off the header, so only the scroll changes the tone.
    await page.mouse.move(width / 2, 800);
    const header = page.locator('[data-header]');
    const mark = page.locator(logo);
    await expect(header).toHaveAttribute('data-tone', 'dark');
    await expect(mark).toHaveCSS('filter', 'none');
    await expect(mark).toHaveCSS('transition-property', 'all');
    await expect(mark).toHaveCSS('transition-duration', '0.3s');
    await expect(mark).toHaveCSS('transition-timing-function', 'ease');
    await expect(mark).toHaveCSS('transition-delay', '0s');

    // Bring the breadcrumb's top 2px past the flip line, waiting first for its
    // reveal (it moves up as it fades in). The header turns white once the
    // breadcrumb's top is `--spacing-header-flip` (103px) from the window's
    // top or less, at every width, as live (#493; the exact line is
    // `header-dark-flip-point.spec.ts`'s), so 2px past it is enough.
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      const crumb = document.querySelector('[data-breadcrumb]')!;
      const line = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--spacing-header-flip'));
      scrollTo({ top: crumb.getBoundingClientRect().top + scrollY - line + 2, behavior: 'instant' });
    });
    await expect(header).toHaveAttribute('data-tone', 'light');
    await expect(mark).toHaveCSS('filter', 'brightness(0)');

    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await expect(header).toHaveAttribute('data-tone', 'dark');
    await expect(mark).toHaveCSS('filter', 'none');
  });
}
