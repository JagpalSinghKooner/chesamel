// The header's mega menu, phone menu and controls, as live's (#87, part of
// #66). Live's values are in the pull request's measurement table, measured
// with scripts/measure-live/.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { revealAll } from './reveal-all';

const AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

test.describe('from 1024px', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('hovering a section opens its full-width panel under the header; leaving closes it', async ({ page }) => {
    await page.goto('/what-we-do/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    const item = nav.getByRole('button', { name: 'What we do' });
    const featured = nav.getByRole('link', { name: 'What We Do', exact: true });

    await expect(featured).toBeHidden();
    await item.hover();
    await expect(item).toHaveAttribute('aria-expanded', 'true');
    await expect(featured).toBeVisible();

    const panel = await box(page, '#site-nav-1');
    expect(panel).toMatchObject({ x: 0, y: 102, width: 1440, height: 165.5 });
    // Live's featured button: 192 by 49 at the column's left, Lime.
    expect(await featured.boundingBox()).toMatchObject({ x: 80, y: 142, width: 192, height: 49 });
    // Three columns of 327px, 8px apart, from x 362.
    const lefts = await nav.locator('#site-nav-1 ul a').evaluateAll((as) => as.map((a) => Math.round(a.getBoundingClientRect().left)));
    expect(lefts).toEqual([362, 697, 1033, 362]);

    await page.mouse.move(700, 600);
    await expect(featured).toBeHidden();
    await expect(item).toHaveAttribute('aria-expanded', 'false');
  });

  test('Insights shows two featured buttons, the second outlined', async ({ page }) => {
    await page.goto('/what-we-do/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('button', { name: 'Insights' }).hover();
    await expect(nav.getByRole('link', { name: 'All our Insights' })).toHaveAttribute('href', '/insights/');
    const industries = nav.getByRole('link', { name: 'View Industries' });
    await expect(industries).toHaveAttribute('href', '/industries/');
    expect(await industries.boundingBox()).toMatchObject({ x: 80, y: 201, width: 192, height: 49 });
    await expect(industries).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  });

  test('the keyboard opens a section with Enter and closes it with Escape', async ({ page }) => {
    await page.goto('/what-we-do/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    const item = nav.getByRole('button', { name: 'Culture & Careers' });
    await item.focus();
    await page.keyboard.press('Enter');
    await expect(item).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.getByRole('link', { name: 'Our Values' })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(nav.getByRole('link', { name: 'Our Values' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(nav.getByRole('link', { name: 'Our Values' })).toBeHidden();
    await expect(item).toBeFocused();
  });

  test('a clicked section stays open when the pointer leaves, until clicked again', async ({ page }) => {
    await page.goto('/what-we-do/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    const item = nav.getByRole('button', { name: 'Who we are' });
    await item.click();
    await page.mouse.move(700, 600);
    await expect(nav.getByRole('link', { name: 'Our Teams' })).toBeVisible();
    await item.click();
    await expect(nav.getByRole('link', { name: 'Our Teams' })).toBeHidden();
  });

  test('the top-level nav starts at x 362, in line with the panel’s link grid, as live’s', async ({ page }) => {
    await page.goto('/what-we-do/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    // Live's: `all-menu-items … lefts 362,505,649,761` (measure.mjs /what-we-do/ at 1440).
    const lefts = await nav.locator('[data-nav-item]').evaluateAll((lis) => lis.map((li) => Math.round(li.getBoundingClientRect().left)));
    expect(lefts).toEqual([362, 505, 649, 761]);
    // The controls still end at the column's right edge, x 1360, as live's (1075 + 285).
    const talk = (await page.getByRole('banner').getByRole('link', { name: 'Let’s Talk' }).boundingBox())!;
    expect(Math.round(talk.x + talk.width)).toBe(1360);
  });

  test('the controls are 48px tall, 12px apart, with 16px text', async ({ page }) => {
    await page.goto('/what-we-do/');
    const header = page.getByRole('banner');
    const qatar = await header.getByRole('link', { name: 'Qatar' }).boundingBox();
    const search = await header.getByRole('button', { name: 'Search' }).boundingBox();
    const talk = await header.getByRole('link', { name: 'Let’s Talk' }).boundingBox();
    for (const b of [qatar!, search!, talk!]) expect(b.height).toBe(48);
    expect(search!.width).toBe(48);
    // Live's: 111 and 102 wide (motion.mjs on /).
    expect(Math.abs(qatar!.width - 111)).toBeLessThanOrEqual(2);
    expect(Math.abs(talk!.width - 102)).toBeLessThanOrEqual(2);
    expect(search!.x - (qatar!.x + qatar!.width)).toBe(12);
    expect(talk!.x - (search!.x + search!.width)).toBe(12);
    await expect(header.getByRole('link', { name: 'Qatar' })).toHaveCSS('font-size', '16px');
  });

  test('the homepage header turns white under the pointer, and its Qatar link takes live’s hover', async ({ page }) => {
    await page.goto('/');
    const header = page.locator('[data-header]');
    await expect(header).toHaveAttribute('data-tone', 'dark');
    const qatar = header.getByRole('link', { name: 'Qatar' });
    await qatar.hover();
    await expect(header).toHaveAttribute('data-tone', 'light');
    await expect(qatar).toHaveCSS('background-color', 'rgba(14, 14, 14, 0.2)');
  });

  test('has no WCAG AA violations with a section open', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Insights' }).click();
    await revealAll(page);
    const results = await new AxeBuilder({ page }).include('header').withTags(AA).analyze();
    expect(results.violations).toEqual([]);
  });

  test('the homepage header passes AA over every light band (R2)', async ({ page }) => {
    await page.goto('/');
    await revealAll(page);
    // Every band whose background is light: off-white or white.
    const tops = await page.locator('main > *, main section').evaluateAll((els) =>
      els
        .filter((e) => ['rgb(245, 245, 245)', 'rgb(255, 255, 255)'].includes(getComputedStyle(e).backgroundColor) && e.getBoundingClientRect().height > 200)
        .map((e) => Math.round(e.getBoundingClientRect().top + scrollY)),
    );
    expect(tops.length).toBeGreaterThan(0);
    for (const top of tops) {
      await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), top);
      await page.mouse.move(700, 600);
      const results = await new AxeBuilder({ page }).include('header').withTags(AA).analyze();
      expect(results.violations, `band at ${top}px`).toEqual([]);
    }
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the open menu fills the screen under the header, with live’s buttons and the controls at its foot', async ({ page }) => {
    await page.goto('/what-we-do/');
    // Live's Menu button: 94 by 48 (measure.mjs / at 390: `widths 120,94`).
    expect(await page.getByRole('button', { name: 'Menu' }).boundingBox()).toMatchObject({ width: 94, height: 48 });
    await page.getByRole('button', { name: 'Menu' }).click();
    const menu = page.locator('#site-menu');
    // It grows over live's 0.5s (ticket 319), so its box is read once it has.
    await expect.poll(() => menu.boundingBox()).toMatchObject({ x: 0, y: 73, width: 390, height: 844 - 73 });
    await expect(menu).toHaveCSS('background-color', 'rgb(245, 245, 245)');

    const nav = page.getByRole('navigation', { name: 'Main' });
    // Each label links to its section's page; the arrow box opens its links.
    await expect(nav.getByRole('link', { name: 'Who we are' })).toHaveAttribute('href', '/who-we-are/');
    await expect(nav.getByRole('link', { name: 'Our Teams' })).toBeHidden();
    await nav.getByRole('button', { name: 'Who we are' }).click();
    await expect(nav.getByRole('link', { name: 'Our Teams' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Who We Are', exact: true })).toBeHidden();

    await expect(menu.getByRole('link', { name: 'View Industries' })).toHaveAttribute('href', '/industries/');
    await expect(menu.getByRole('link', { name: 'All our Services' })).toHaveAttribute('href', '/what-we-do/');
    for (const name of ['View Industries', 'All our Services']) expect((await menu.getByRole('link', { name }).boundingBox())!.width).toBe(350);
    for (const control of [menu.getByRole('link', { name: 'Qatar' }), menu.getByRole('button', { name: 'Search' }), menu.getByRole('link', { name: 'Let’s Talk' })]) {
      expect((await control.boundingBox())!.height).toBe(48);
    }
  });
});

test('no Qatar link is marked as Arabic, and each still goes to the Qatar page', async ({ page }) => {
  await page.goto('/');
  const links = page.getByRole('link', { name: 'Qatar', exact: true });
  expect(await links.count()).toBeGreaterThan(1);
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute('href', '/ar/who-we-are/');
    await expect(link).not.toHaveAttribute('hreflang', /.*/);
  }
});
