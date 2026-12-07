import { test, expect, type Page } from '@playwright/test';

// The dark look's header turns white once the breadcrumb scrolls up to it
// (ticket 493), as live's script turns `.seoworks-navigation.dark-header` into
// `light-header` on every scroll, at every width, and turns dark again back at
// the top. Ours once flipped late, because its observer measured the
// breadcrumb while its Section's reveal still held it down.

// The breadcrumb's layout top on the page, without the reveal's `translate`.
const layoutTop = (page: Page) =>
  page.locator('[data-breadcrumb]').evaluate((element) => {
    let top = 0;
    for (let at: HTMLElement | null = element as HTMLElement; at; at = at.offsetParent as HTMLElement | null) top += at.offsetTop + (at === element ? 0 : at.clientTop);
    return top;
  });

const scrollTo = (page: Page, y: number) => page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);

for (const width of [1440, 1024, 768, 390]) {
  test(`dark look at ${width}: white once the breadcrumb reaches the header, dark again at the top`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/what-we-do/');
    // Keep the pointer off the header, so only the scroll changes the tone.
    await page.mouse.move(width / 2, 850);
    const header = page.locator('[data-header]');
    await expect(header).toHaveAttribute('data-tone', 'dark');

    // At once, while the breadcrumb's Section may still be revealing.
    const top = await layoutTop(page);
    await scrollTo(page, top);
    await expect(header).toHaveAttribute('data-tone', 'light');
    await scrollTo(page, 0);
    await expect(header).toHaveAttribute('data-tone', 'dark');
    await scrollTo(page, top);
    await expect(header).toHaveAttribute('data-tone', 'light');
    await scrollTo(page, 0);
    await expect(header).toHaveAttribute('data-tone', 'dark');
  });
}
