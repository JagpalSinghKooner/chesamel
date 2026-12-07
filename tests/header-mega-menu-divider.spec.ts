// From 1024px the open mega menu panel is filled with the page grey (the
// Project Manager's option A on #885, an R2 row in the register: live's
// `child-menu-inner` is transparent), and carries live's 1px grey divider
// (`.child-menu-inner::before`, rgb(181, 186, 191)) between the featured
// column and the links, from the top to the foot of the columns row (#886).
// Colours and structure only, never a size (ADR-0015).
import { test, expect, type Page } from '@playwright/test';

const PAGE_GREY = 'rgb(245, 245, 245)';
const DIVIDER = 'rgb(181, 186, 191)';

async function divider(page: Page, panelId: string) {
  return page.locator(`#${panelId}`).evaluate((panel) => {
    const col = panel.querySelector('[data-nav-featured]') as HTMLElement;
    const links = panel.querySelector('ul') as HTMLElement;
    const after = getComputedStyle(col, '::after');
    const c = col.getBoundingClientRect();
    const right = parseFloat(after.right);
    const width = parseFloat(after.width);
    const height = parseFloat(after.height);
    const top = c.top + parseFloat(after.top);
    return {
      content: after.content,
      bg: after.backgroundColor,
      position: after.position,
      left: c.right - right - width,
      right: c.right - right,
      top,
      bottom: top + height,
      colRight: c.right,
      colTop: c.top,
      colBottom: c.bottom,
      linksLeft: links.getBoundingClientRect().left,
      linksBottom: links.getBoundingClientRect().bottom,
    };
  });
}

for (const width of [1024, 1440, 1920]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('the open panel is page grey, with the grey divider halfway between the featured column and the links', async ({ page }) => {
      await page.goto('/what-we-do/');
      const nav = page.getByRole('navigation', { name: 'Main' });
      for (const [k, name] of ['Who we are', 'What we do'].entries()) {
        await nav.getByRole('button', { name }).hover();
        const panel = page.locator(`#site-nav-${k}`);
        await expect(panel).toHaveAttribute('data-open', /.*/);
        await expect(panel).toHaveCSS('background-color', PAGE_GREY);

        const d = await divider(page, `site-nav-${k}`);
        expect(d.content).toBe('""');
        expect(d.bg).toBe(DIVIDER);
        expect(d.position).toBe('absolute');
        // Beside both columns, inside the gap between them.
        expect(d.left).toBeGreaterThan(d.colRight);
        expect(d.right).toBeLessThan(d.linksLeft);
        // Halfway across the gap, as live's.
        expect(Math.abs(d.left - d.colRight - (d.linksLeft - d.right))).toBeLessThanOrEqual(1);
        // From the top to the foot of the columns row, as live's.
        expect(Math.abs(d.top - d.colTop)).toBeLessThanOrEqual(1);
        expect(Math.abs(d.bottom - d.colBottom)).toBeLessThanOrEqual(1);
        expect(d.colBottom).toBeGreaterThanOrEqual(d.linksBottom - 1);
      }
    });
  });
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the panel stacks with no featured column, so no divider shows', async ({ page }) => {
    await page.goto('/what-we-do/');
    await page.getByRole('button', { name: 'Menu' }).click();
    const nav = page.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('button', { name: 'Who we are' }).click();
    await expect(nav.getByRole('link', { name: 'Our Teams', exact: true })).toBeVisible();
    await expect(page.locator('#site-nav-0 [data-nav-featured]')).toBeHidden();
  });
});
