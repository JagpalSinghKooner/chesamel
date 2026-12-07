// Every mega menu panel link carries live's arrow box (`child-link-button`,
// #846): a bordered box with an Indigo up-right arrow, before the label from
// 1024px and at the row's right end on a phone, hidden from assistive
// technology. Hovering the link turns its label Indigo and fills the box
// Indigo with a white arrow, as live's. Structure and colours only, never a
// size (ADR-0015).
import { test, expect, type Page } from '@playwright/test';

const INDIGO = 'rgb(115, 66, 255)';
const BORDER = 'rgb(217, 219, 222)';
const WHITE = 'rgb(255, 255, 255)';

const panelLinks = (page: Page) => page.locator('[data-header] [data-nav-panel] ul a');

test('every panel link holds one arrow box, hidden from assistive technology', async ({ page }) => {
  await page.goto('/what-we-do/');
  const links = panelLinks(page);
  const count = await links.count();
  // Live has 12 panel links (motion.mjs "--select=.child-link-button" printed "(12 hovered)").
  expect(count).toBe(12);
  for (const link of await links.all()) {
    const box = link.locator('[data-nav-link-arrow]');
    await expect(box).toHaveCount(1);
    await expect(box).toHaveAttribute('aria-hidden', 'true');
    await expect(box.locator('svg[data-icon="arrow-up-right"]')).toHaveCount(1);
  }
  // The box adds nothing to a link's name.
  await expect(page.getByRole('link', { name: 'Our Teams', exact: true, includeHidden: true }).first()).toBeAttached();
});

test.describe('from 1024px', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the box sits before the label, with live’s colours, and fills Indigo on hover', async ({ page }) => {
    await page.goto('/what-we-do/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('button', { name: 'Who we are' }).hover();
    const link = nav.getByRole('link', { name: 'Our Teams', exact: true });
    await expect(link).toBeVisible();
    const box = link.locator('[data-nav-link-arrow]');

    // Before the label: the box starts the link, and the label's text follows it.
    const [l, b] = [(await link.boundingBox())!, (await box.boundingBox())!];
    expect(Math.abs(b.x - l.x)).toBeLessThanOrEqual(1);
    const textLeft = await link.evaluate((a) => {
      const range = document.createRange();
      range.selectNodeContents(a);
      range.setStartAfter(a.querySelector('[data-nav-link-arrow]')!);
      return range.getBoundingClientRect().left;
    });
    expect(textLeft).toBeGreaterThanOrEqual(b.x + b.width);

    await expect(box).toHaveCSS('border-top-color', BORDER);
    await expect(box).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(box).toHaveCSS('color', INDIGO);
    await expect(box).toHaveCSS('transition-duration', '0.3s');

    await link.hover();
    await expect(link).toHaveCSS('color', INDIGO);
    await expect(box).toHaveCSS('background-color', INDIGO);
    await expect(box).toHaveCSS('border-top-color', INDIGO);
    await expect(box).toHaveCSS('color', WHITE);
  });

  test('the keyboard still opens a section, reaches its links and closes it', async ({ page }) => {
    await page.goto('/what-we-do/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    const item = nav.getByRole('button', { name: 'Who we are' });
    await item.focus();
    await page.keyboard.press('Enter');
    await expect(item).toHaveAttribute('aria-expanded', 'true');
    // Past the featured link to the first panel link.
    const teams = nav.getByRole('link', { name: 'Our Teams', exact: true });
    for (let i = 0; i < 5 && !(await teams.evaluate((a) => a === document.activeElement)); i += 1) await page.keyboard.press('Tab');
    await expect(teams).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(teams).toBeHidden();
    await expect(item).toBeFocused();
  });
});

test.describe('at 1024px', () => {
  test.use({ viewport: { width: 1024, height: 900 } });

  test('the panel keeps live’s three columns: Who we are’s two links side by side, What we do’s fourth under its first', async ({ page }) => {
    await page.goto('/what-we-do/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('button', { name: 'Who we are' }).hover();
    const [teams, network] = [(await nav.getByRole('link', { name: 'Our Teams', exact: true }).boundingBox())!, (await nav.getByRole('link', { name: 'Our Network', exact: true }).boundingBox())!];
    expect(Math.abs(network.y - teams.y)).toBeLessThanOrEqual(1);
    expect(network.x).toBeGreaterThan(teams.x + teams.width);

    await nav.getByRole('button', { name: 'What we do' }).hover();
    const lefts = await nav.locator('#site-nav-1 ul a').evaluateAll((as) => as.map((a) => Math.round(a.getBoundingClientRect().left)));
    expect(lefts[0]).toBeLessThan(lefts[1]);
    expect(lefts[1]).toBeLessThan(lefts[2]);
    expect(lefts[3]).toBe(lefts[0]);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the box sits at the row’s right end, after the label, and fills Indigo on hover', async ({ page }) => {
    await page.goto('/what-we-do/');
    await page.getByRole('button', { name: 'Menu' }).click();
    const nav = page.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('button', { name: 'Who we are' }).click();
    const link = nav.getByRole('link', { name: 'Our Teams', exact: true });
    await expect(link).toBeVisible();
    const box = link.locator('[data-nav-link-arrow]');

    const [l, b] = [(await link.boundingBox())!, (await box.boundingBox())!];
    expect(Math.abs(b.x + b.width - (l.x + l.width))).toBeLessThanOrEqual(1);
    const textRight = await link.evaluate((a) => {
      const range = document.createRange();
      range.selectNodeContents(a);
      range.setStartAfter(a.querySelector('[data-nav-link-arrow]')!);
      return range.getBoundingClientRect().right;
    });
    expect(textRight).toBeLessThanOrEqual(b.x);

    await expect(box).toHaveCSS('border-top-color', BORDER);
    await expect(box).toHaveCSS('color', INDIGO);
    await link.hover();
    await expect(link).toHaveCSS('color', INDIGO);
    await expect(box).toHaveCSS('background-color', INDIGO);
    await expect(box).toHaveCSS('color', WHITE);
  });
});
