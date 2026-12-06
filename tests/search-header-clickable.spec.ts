// The header while the search panel is open (ticket 497): its links answer
// clicks and its mega menu opens over the panel, as live's (`elementFromPoint`
// on live's open panel gave each header link, and live's mega menu showed over
// its panel). Keyboard focus still stays in the panel (R2).
import { test, expect, type Page } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

// Whether a click at the middle of each visible match of `selector` would land
// on it (the element itself or something inside it).
const answersAtCentre = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const targets = [...document.querySelectorAll<HTMLElement>(selector)].filter((e) => e.offsetWidth > 0);
    if (targets.length === 0) return 'missing';
    return targets.every((target) => {
      const box = target.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return hit !== null && target.contains(hit);
    });
  }, selector);

test.describe('from 1024px', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const open = async (page: Page) => {
    await page.goto('/what-we-do/');
    await page.locator('[data-header]').getByRole('button', { name: 'Search' }).click();
    await expect(page.locator('[data-search-panel]')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Search' }).getByRole('searchbox')).toBeFocused();
  };

  test('every header link and section answers a click while the panel is open', async ({ page }) => {
    await open(page);
    expect(await page.locator('[data-header] [data-nav-toggle]:visible').count()).toBe(4);
    for (const selector of [
      '[data-header] a[href="/"]',
      '[data-header] [data-nav-toggle]',
      '[data-header] a[href="/ar/who-we-are/"]',
      '[data-header] a[href="/contact/"]',
    ]) {
      expect(await answersAtCentre(page, selector), selector).toBe(true);
    }
    await page.locator('[data-header]').getByRole('link', { name: 'Let’s Talk' }).click();
    await expect(page).toHaveURL(/\/contact\/$/);
  });

  test('a section hovered opens its mega menu over the open panel, which stays open', async ({ page }) => {
    await open(page);
    const nav = page.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('button', { name: 'Who we are' }).hover();
    const link = nav.getByRole('link', { name: 'Our Network' });
    await expect(link).toBeVisible();
    await expect.poll(() => answersAtCentre(page, '[data-header] [data-nav-panel] a[href="/who-we-are/network/"]')).toBe(true);
    await expect(page.locator('[data-search-panel]')).toBeVisible();
  });

  test('Tab still stays in the panel, and the search button closes it', async ({ page }) => {
    await open(page);
    const dialog = page.getByRole('dialog', { name: 'Search' });
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    await page.locator('[data-header]').getByRole('button', { name: 'Search' }).click();
    await expect(page.locator('[data-search-panel]')).toBeHidden();
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the logo answers while the panel is open, and Menu closes the menu and the panel', async ({ page }) => {
    await page.goto('/what-we-do/');
    const toggle = page.getByRole('button', { name: 'Menu' });
    await toggle.click();
    await page.locator('[data-header]').getByRole('button', { name: 'Search' }).click();
    const panel = page.locator('[data-search-panel]');
    await expect(panel).toBeVisible();

    expect(await answersAtCentre(page, '[data-header] a[href="/"]')).toBe(true);
    expect(await answersAtCentre(page, '[data-header] [data-menu-toggle]')).toBe(true);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(panel).toBeHidden();
    await expect(toggle).toBeFocused();
    await page.waitForTimeout(800);
    await expect(toggle).toBeFocused();
  });
});
