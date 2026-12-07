// The header's interactions #87 left unmeasured, copied from live (ticket 319,
// #318's Brief): the dark header turning white under the pointer, the phone
// menu and its sections growing open, the hovers of the phone menu and the
// mega menu, and the search panel staying open after a click outside it.
// Live's values are in the pull request's measurement table.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { revealAll } from './reveal-all';

const AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const INDIGO = 'rgb(115, 66, 255)';
const SLATE = 'rgb(61, 69, 77)';
const LIME = 'rgb(194, 240, 15)';

test.describe('from 1024px', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the dark header turns white under the pointer over 0.3s, and back when it leaves', async ({ page }) => {
    await page.goto('/what-we-do/');
    const header = page.locator('[data-header]');
    const logo = header.locator('[data-header-logo]');
    await page.mouse.move(700, 600);
    await expect(header).toHaveAttribute('data-tone', 'dark');
    await expect(header).toHaveCSS('background-color', 'rgb(20, 31, 38)');
    await expect(header).toHaveCSS('transition-duration', '0.3s');
    await expect(header).toHaveCSS('transition-timing-function', 'ease');

    await page.mouse.move(700, 50);
    await expect(header).toHaveAttribute('data-tone', 'light');
    await expect(header).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(logo).toHaveCSS('filter', 'brightness(0)');

    await page.mouse.move(700, 600);
    await expect(header).toHaveAttribute('data-tone', 'dark');
    await expect(header).toHaveCSS('background-color', 'rgb(20, 31, 38)');
    await expect(logo).toHaveCSS('filter', 'none');
  });

  test('past the breadcrumb, the header stays white when the pointer leaves it', async ({ page }) => {
    await page.goto('/what-we-do/');
    const header = page.locator('[data-header]');
    const top = await page.locator('[data-breadcrumb]').evaluate((e) => e.getBoundingClientRect().top + scrollY);
    await page.evaluate((y) => scrollTo(0, y), top - 10);
    await page.mouse.move(700, 50);
    await expect(header).toHaveAttribute('data-tone', 'light');
    await page.mouse.move(700, 600);
    await expect(header).toHaveAttribute('data-tone', 'light');
  });

  test('“Let’s Talk” hovered on the dark header: the header is white and the button clears to Slate text', async ({ page }) => {
    await page.goto('/what-we-do/');
    const talk = page.locator('[data-header]').getByRole('link', { name: 'Let’s Talk' });
    await expect(talk).toHaveCSS('background-color', INDIGO);
    await talk.hover();
    await expect(page.locator('[data-header]')).toHaveAttribute('data-tone', 'light');
    await expect(talk).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(talk).toHaveCSS('color', SLATE);
  });

  test('the mega menu’s buttons and links take live’s hovers', async ({ page }) => {
    await page.goto('/what-we-do/');
    const nav = page.getByRole('navigation', { name: 'Main' });

    await nav.getByRole('button', { name: 'Who we are' }).hover();
    const first = nav.getByRole('link', { name: 'Who We Are', exact: true });
    await expect(first).toHaveCSS('background-color', LIME);
    await expect(first).toHaveCSS('transition-duration', '0.3s');
    await expect(first).toHaveCSS('transition-timing-function', 'ease');
    await first.hover();
    await expect(first).toHaveCSS('background-color', SLATE);
    await expect(first).toHaveCSS('color', LIME);

    const link = nav.getByRole('link', { name: 'Our Network' });
    await expect(link).toHaveCSS('transition-timing-function', 'ease');
    await link.hover();
    await expect(link).toHaveCSS('color', INDIGO);

    await nav.getByRole('button', { name: 'Insights' }).hover();
    const outlined = nav.getByRole('link', { name: 'View Industries' });
    await expect(outlined).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await outlined.hover();
    await expect(outlined).toHaveCSS('background-color', INDIGO);
    await expect(outlined).toHaveCSS('color', 'rgb(245, 245, 245)');
  });

  test('a click on the header or the search panel leaves the panel open; “close search” and Escape close it', async ({ page }) => {
    await page.goto('/what-we-do/');
    const button = page.locator('[data-header]').getByRole('button', { name: 'Search' });
    const panel = page.locator('[data-search-panel]');
    await button.click();
    await expect(panel).toBeVisible();

    // Live's header at 300,52 and the panel at 700,600 (ticket 319).
    await page.mouse.click(300, 52);
    await page.mouse.click(700, 600);
    await page.waitForTimeout(600);
    await expect(panel).toBeVisible();
    // With the pointer on the open panel the header is white and the button rests at live's 0.1 tint.
    await expect(page.locator('[data-header]')).toHaveAttribute('data-tone', 'light');
    await expect(button).toHaveCSS('background-color', 'rgba(14, 14, 14, 0.1)');

    await panel.getByRole('button', { name: 'close search' }).click();
    await expect(panel).toBeHidden();

    await button.click();
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(button).toBeFocused();
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  // Opens the menu and waits for it to finish growing, so nothing in it is still moving.
  const openMenu = async (page: Page) => {
    await page.getByRole('button', { name: 'Menu' }).click();
    await grown(page);
  };
  // The menu is open and its growing transition has finished.
  const grown = async (page: Page) => {
    const menu = page.locator('#site-menu');
    await expect(menu).toBeVisible();
    await expect.poll(() => menu.evaluate((m) => m.getAnimations().length)).toBe(0);
  };

  test('the menu grows open over 0.5s and shrinks back, out of reach while closed; the header is white while it is open', async ({ page }) => {
    await page.goto('/what-we-do/');
    const header = page.locator('[data-header]');
    const menu = page.locator('#site-menu');
    const toggle = page.getByRole('button', { name: 'Menu' });
    await page.mouse.move(200, 600);
    await expect(header).toHaveAttribute('data-tone', 'dark');
    await expect(menu).toHaveCSS('height', '0px');
    await expect(menu).toHaveCSS('transition-duration', '0.5s');
    await expect(menu).toHaveCSS('transition-timing-function', 'ease');
    await expect(page.getByRole('link', { name: 'All our Services' })).toBeHidden();

    await toggle.click();
    await expect(header).toHaveAttribute('data-tone', 'light');
    await grown(page);
    await expect(page.getByRole('link', { name: 'All our Services' })).toBeVisible();

    await toggle.click();
    await expect(menu).toHaveCSS('height', '0px');
    await expect(menu).toHaveCSS('visibility', 'hidden');
    await page.mouse.move(200, 600);
    await expect(header).toHaveAttribute('data-tone', 'dark');
  });

  test('a section’s links grow open over 0.3s to their own height and shrink back', async ({ page }) => {
    await page.goto('/what-we-do/');
    await openMenu(page);
    const nav = page.getByRole('navigation', { name: 'Main' });
    const panel = page.locator('#site-nav-0');
    await expect(panel).toHaveCSS('max-height', '0px');
    await expect(panel).toHaveCSS('transition-duration', '0.3s');
    await expect(panel).toHaveCSS('transition-timing-function', 'ease');

    await nav.getByRole('button', { name: 'Who we are' }).click();
    const full = await panel.evaluate((e) => e.scrollHeight);
    expect(full).toBeGreaterThan(0);
    await expect(panel).toHaveCSS('height', `${full}px`);
    await expect(nav.getByRole('link', { name: 'Our Network' })).toBeVisible();

    await nav.getByRole('button', { name: 'Who we are' }).click();
    await expect(panel).toHaveCSS('height', '0px');
    await expect(nav.getByRole('link', { name: 'Our Network' })).toBeHidden();
  });

  test('a section hovered: the label turns Indigo and the arrow box fills Indigo with a white arrow', async ({ page }) => {
    await page.goto('/what-we-do/');
    await openMenu(page);
    const nav = page.getByRole('navigation', { name: 'Main' });
    const label = nav.getByRole('link', { name: 'Who we are' });
    const arrow = nav.getByRole('button', { name: 'Who we are' });
    await expect(arrow).toHaveCSS('border-top-color', 'rgb(217, 219, 222)');
    await expect(arrow).toHaveCSS('transition-duration', '0.3s');

    await label.hover();
    await expect(label).toHaveCSS('color', INDIGO);
    await expect(arrow).toHaveCSS('background-color', INDIGO);
    await expect(arrow).toHaveCSS('border-top-color', INDIGO);
    await expect(arrow).toHaveCSS('color', 'rgb(255, 255, 255)');
  });

  test('the menu’s two buttons take live’s hovers', async ({ page }) => {
    await page.goto('/what-we-do/');
    await openMenu(page);
    const menu = page.locator('#site-menu');
    const industries = menu.getByRole('link', { name: 'View Industries' });
    const services = menu.getByRole('link', { name: 'All our Services' });
    await expect(industries).toHaveCSS('transition-timing-function', 'ease-in-out');
    await industries.hover();
    await expect(industries).toHaveCSS('background-color', 'rgb(217, 219, 222)');
    await services.hover();
    await expect(services).toHaveCSS('background-color', SLATE);
    await expect(services).toHaveCSS('color', LIME);
  });

  test('the open menu with a section open and hovered has no WCAG AA violations', async ({ page }) => {
    await page.goto('/what-we-do/');
    await openMenu(page);
    const nav = page.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('button', { name: 'Who we are' }).click();
    await nav.getByRole('link', { name: 'Who we are' }).hover();
    await expect(nav.getByRole('button', { name: 'Who we are' })).toHaveCSS('background-color', INDIGO);
    await revealAll(page);
    const results = await new AxeBuilder({ page }).include('header').withTags(AA).analyze();
    expect(results.violations).toEqual([]);
  });
});
