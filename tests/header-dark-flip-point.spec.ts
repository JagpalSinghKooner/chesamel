import { test, expect, type Page } from '@playwright/test';

// Where the dark look's header turns white (ticket 493). Live's script turns
// `.seoworks-navigation.dark-header` into `light-header` on every scroll once
// `.seoworks-breadcrumbs`' `getBoundingClientRect().top<=103`, at every width:
// at 1440 and 1024 that is about its header's foot, at 768 and 390 (a 73px
// header) 30px before the breadcrumb reaches it. A 1px-step scroll of live's
// /what-we-do/ turned white with the breadcrumb's top at 103px at 1440, 1024,
// 768 and 390. Ours flipped about 30px late at the foot, because its observer
// measured the breadcrumb while its Section's reveal still held it 2rem down.

// The breadcrumb's layout top on the page, without the reveal's `translate`.
const layoutTop = (page: Page) =>
  page.locator('[data-breadcrumb]').evaluate((element) => {
    let top = 0;
    for (let at: HTMLElement | null = element as HTMLElement; at; at = at.offsetParent as HTMLElement | null) top += at.offsetTop + (at === element ? 0 : at.clientTop);
    return top;
  });

const scrollTo = (page: Page, y: number) => page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);

for (const width of [1440, 1024, 768, 390]) {
  test(`dark look at ${width}: white once the breadcrumb's top is 103px from the window's top, dark 2px below that`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/what-we-do/');
    // Keep the pointer off the header, so only the scroll changes the tone.
    await page.mouse.move(width / 2, 850);
    const header = page.locator('[data-header]');
    await expect(header).toHaveAttribute('data-tone', 'dark');

    // At once, while the breadcrumb's Section may still be revealing.
    const top = await layoutTop(page);
    await scrollTo(page, top - 101);
    await expect(header).toHaveAttribute('data-tone', 'light');
    await scrollTo(page, top - 105);
    await expect(header).toHaveAttribute('data-tone', 'dark');
    await scrollTo(page, top - 101);
    await expect(header).toHaveAttribute('data-tone', 'light');
    await scrollTo(page, 0);
    await expect(header).toHaveAttribute('data-tone', 'dark');
  });
}
