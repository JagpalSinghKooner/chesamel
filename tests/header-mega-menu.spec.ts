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

    // The panel spans the window, under the header.
    const panel = await box(page, '#site-nav-1');
    const header = (await page.getByRole('banner').boundingBox())!;
    expect(panel.x).toBe(0);
    expect(Math.abs(panel.width - page.viewportSize()!.width)).toBeLessThanOrEqual(1);
    expect(panel.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
    // The featured button sits left of the link grid.
    const button = (await featured.boundingBox())!;
    // Three columns: the fourth link wraps under the first.
    const lefts = await nav.locator('#site-nav-1 ul a').evaluateAll((as) => as.map((a) => Math.round(a.getBoundingClientRect().left)));
    expect(button.x + button.width).toBeLessThanOrEqual(lefts[0]);
    expect(lefts[0]).toBeLessThan(lefts[1]);
    expect(lefts[1]).toBeLessThan(lefts[2]);
    expect(lefts[3]).toBe(lefts[0]);

    await page.mouse.move(700, 600);
    await expect(featured).toBeHidden();
    await expect(item).toHaveAttribute('aria-expanded', 'false');
  });

  test('Insights shows two featured buttons, the second outlined', async ({ page }) => {
    await page.goto('/what-we-do/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('button', { name: 'Insights' }).hover();
    const insights = nav.getByRole('link', { name: 'All our Insights' });
    await expect(insights).toHaveAttribute('href', '/insights/');
    const industries = nav.getByRole('link', { name: 'View Industries' });
    await expect(industries).toHaveAttribute('href', '/industries/');
    // The second sits under the first, at the same left.
    const [first, second] = [(await insights.boundingBox())!, (await industries.boundingBox())!];
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
    expect(Math.abs(second.x - first.x)).toBeLessThanOrEqual(1);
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

  test('the top-level nav starts in line with the panel’s link grid, as live’s', async ({ page }) => {
    await page.goto('/what-we-do/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    const lefts = await nav.locator('[data-nav-item]').evaluateAll((lis) => lis.map((li) => Math.round(li.getBoundingClientRect().left)));
    for (let i = 1; i < lefts.length; i += 1) expect(lefts[i]).toBeGreaterThan(lefts[i - 1]);
    await nav.getByRole('button', { name: 'What we do' }).hover();
    const grid = (await nav.locator('#site-nav-1 ul a').first().boundingBox())!;
    expect(Math.abs(lefts[0] - grid.x)).toBeLessThanOrEqual(1);
  });

  test('the controls sit in one row: Qatar, Search, Let’s Talk', async ({ page }) => {
    await page.goto('/what-we-do/');
    const header = page.getByRole('banner');
    const qatar = (await header.getByRole('link', { name: 'Qatar' }).boundingBox())!;
    const search = (await header.getByRole('button', { name: 'Search' }).boundingBox())!;
    const talk = (await header.getByRole('link', { name: 'Let’s Talk' }).boundingBox())!;
    for (const b of [search, talk]) expect(Math.abs(b.y - qatar.y)).toBeLessThanOrEqual(1);
    expect(search.x).toBeGreaterThanOrEqual(qatar.x + qatar.width);
    expect(talk.x).toBeGreaterThanOrEqual(search.x + search.width);
  });

  test('the homepage header turns white under the pointer, and its Qatar link takes live’s hover', async ({ page }) => {
    await page.goto('/');
    const header = page.locator('[data-header]');
    // The pointer starts at the window's top-left corner, over the homepage's
    // fixed header, so it is moved off first: Chromium sometimes sends the
    // header a pointerover for it while the page loads, which rightly turns
    // the header white (#820).
    await page.mouse.move(700, 600);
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

  test('the open menu fills the screen under the header, with live’s buttons and the controls', async ({ page }) => {
    await page.goto('/what-we-do/');
    const toggle = (await page.getByRole('button', { name: 'Menu' }).boundingBox())!;
    await page.getByRole('button', { name: 'Menu' }).click();
    const menu = page.locator('#site-menu');
    // It grows over live's 0.5s (ticket 319), so its box is read once it has:
    // the window's full width, from under the Menu button to the window's foot
    // (it is the screen's height, so it runs on past the foot, #753).
    const viewport = page.viewportSize()!;
    await expect
      .poll(async () => {
        const m = (await menu.boundingBox())!;
        return m.x === 0 && Math.abs(m.width - viewport.width) <= 1 && m.y >= toggle.y + toggle.height && m.y + m.height >= viewport.height - 1;
      })
      .toBe(true);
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
    for (const control of [menu.getByRole('link', { name: 'Qatar' }), menu.getByRole('button', { name: 'Search' }), menu.getByRole('link', { name: 'Let’s Talk' })]) {
      await expect(control).toBeVisible();
    }
  });
});

test('no Qatar link is marked as Arabic, and each still goes to the Qatar page', async ({ page }) => {
  await page.goto('/');
  // Hidden ones too: the phone menu's, and since #741 "Where we are"'s, which
  // shows only below 1024px.
  const links = page.getByRole('link', { name: 'Qatar', exact: true, includeHidden: true });
  expect(await links.count()).toBeGreaterThan(1);
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute('href', '/ar/who-we-are/');
    await expect(link).not.toHaveAttribute('hreflang', /.*/);
  }
});
