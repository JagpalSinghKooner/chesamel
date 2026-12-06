// The layouts #43 copies from live: the header's three looks, the footer's
// offices accordion, and no sideways scroll at phone width.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { revealAll } from './reveal-all';
import { scrollSettled } from './scroll-settled';
import { pages } from './pages';

test.describe('header looks', () => {
  test('the homepage header lies over the hero, see-through, and turns white on hover', async ({ page }) => {
    await page.goto('/');
    const header = page.locator('[data-header]');
    await expect(header).toHaveAttribute('data-variant', 'home');
    await expect(header).toHaveCSS('position', 'fixed');
    // The pointer starts at the top-left corner, over the header.
    await page.mouse.move(700, 800);
    await expect(header).toHaveAttribute('data-tone', 'dark');
    await header.hover();
    await expect(header).toHaveAttribute('data-tone', 'light');
    await page.mouse.move(700, 800);
    await expect(header).toHaveAttribute('data-tone', 'dark');
  });

  test('the homepage header turns white while keyboard focus is in it', async ({ page }) => {
    await page.goto('/');
    const header = page.locator('[data-header]');
    await header.getByRole('link', { name: 'Chesamel home' }).focus();
    await expect(header).toHaveAttribute('data-tone', 'light');
  });

  for (const path of ['/404', '/contact/', '/industries/', '/insights/blog/', '/services/marketing-engine/', '/services/marketing-engine/customer-experience-engagement/', '/acceptable-use-policy/', '/systango-partnership/']) {
    test(`${path} has the white header`, async ({ page }) => {
      await page.goto(path);
      const header = page.locator('[data-header]');
      await expect(header).toHaveAttribute('data-variant', 'white');
      await expect(header).toHaveAttribute('data-tone', 'light');
      await expect(header).toHaveCSS('position', 'sticky');
    });
  }

  for (const width of [1440, 390]) {
    test(`at ${width}px a page's header starts Black and turns white once the breadcrumb reaches it`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/what-we-do/');
      const header = page.locator('[data-header]');
      await expect(header).toHaveAttribute('data-variant', 'dark');
      // The pointer starts at the top-left corner, over the header, which turns it white (ticket 319).
      await page.mouse.move(width / 2, 800);
      await expect(header).toHaveAttribute('data-tone', 'dark');
      const breadcrumb = page.locator('[data-breadcrumb]');
      const top = await breadcrumb.evaluate((e) => e.getBoundingClientRect().top + scrollY);
      await page.evaluate((y) => scrollTo(0, y), top - 10);
      await expect(header).toHaveAttribute('data-tone', 'light');
      await page.evaluate(() => scrollTo(0, 0));
      await expect(header).toHaveAttribute('data-tone', 'dark');
    });
  }

  test('the white header passes axe, scrolled and at the top', async ({ page }) => {
    await page.goto('/what-we-do/');
    await page.evaluate(() => scrollTo(0, 1200));
    await expect(page.locator('[data-header]')).toHaveAttribute('data-tone', 'light');
    await revealAll(page);
    const results = await new AxeBuilder({ page }).include('[data-header]').analyze();
    expect(results.violations).toEqual([]);
  });
});

test.describe('footer offices', () => {
  test('below 1024px each office opens its address, one at a time, by mouse and keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/contact/');
    const accordion = page.locator('[data-office-accordion]');
    const london = accordion.getByRole('button', { name: 'London' });
    const doha = accordion.getByRole('button', { name: 'Doha' });
    await expect(london).toHaveAttribute('aria-expanded', 'false');
    await expect(accordion.getByText('Lincoln’s Inn Fields')).toBeHidden();

    await london.click();
    await expect(london).toHaveAttribute('aria-expanded', 'true');
    await expect(accordion.getByText('Lincoln’s Inn Fields')).toBeVisible();

    await doha.focus();
    await page.keyboard.press('Enter');
    await expect(doha).toHaveAttribute('aria-expanded', 'true');
    await expect(london).toHaveAttribute('aria-expanded', 'false');
    await expect(accordion.getByText('Burj Alfardan')).toBeVisible();
  });

  test('from 1024px the offices sit in a row', async ({ page }) => {
    await page.goto('/contact/');
    await expect(page.locator('[data-office-accordion]')).toBeHidden();
    await expect(page.getByRole('contentinfo').getByRole('listitem').getByText('Sandton', { exact: true })).toBeVisible();
  });

  test('has no SMEs or Employer Branding and Staffing links', async ({ page }) => {
    await page.goto('/');
    const footer = page.getByRole('contentinfo');
    await expect(footer.getByRole('link', { name: 'SMEs' })).toHaveCount(0);
    await expect(footer.getByRole('link', { name: 'Employer Branding and Staffing' })).toHaveCount(0);
  });
});

test('Our Network shows its partners nine to a page, as live, with a Pager', async ({ page }) => {
  await page.goto('/who-we-are/network/');
  const partners = page.locator('[data-paged-cards]');
  const cards = partners.locator('[data-card]');
  await expect(cards.filter({ visible: true })).toHaveCount(9);
  await partners.getByRole('navigation', { name: 'Our Partner Brands pages' }).getByRole('button', { name: '2' }).click();
  await expect(cards.filter({ visible: true })).toHaveCount(1);
  await expect(partners.getByText('Page 2 of 2')).toBeAttached();
  // The new page's first card shows below the header, not under it.
  const headerBottom = await page.locator('[data-header]').evaluate((h) => h.getBoundingClientRect().bottom);
  const firstTop = await cards.filter({ visible: true }).first().evaluate((c) => c.getBoundingClientRect().top);
  expect(firstTop).toBeGreaterThanOrEqual(headerBottom);
});

test.describe('the sticky header never covers what has focus', () => {
  for (const width of [1440, 390]) {
    test(`tabbing backwards through What We Do at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/what-we-do/');
      await page.keyboard.press('End');
      await scrollSettled(page);
      await page.locator('footer').getByRole('link').last().focus();
      const header = page.locator('[data-header]');
      for (let i = 0; i < 120; i++) {
        await page.keyboard.press('Shift+Tab');
        const inHeader = await page.evaluate(() => document.querySelector('[data-header]')!.contains(document.activeElement) || document.activeElement === document.body);
        if (inHeader) break;
        // The focused element's top, less the header's foot: never negative.
        await expect
          .poll(() => page.evaluate(() => (document.activeElement as HTMLElement).getBoundingClientRect().top - document.querySelector('[data-header]')!.getBoundingClientRect().bottom), { message: `focus ${i + 1} from the end`, timeout: 1000 })
          .toBeGreaterThanOrEqual(0);
      }
      await expect(header).toBeVisible();
    });
  }
});

test.describe('the header turns white after a jump, not only after scrolling', () => {
  for (const path of ['/who-we-are/network/', '/careers/account-director/', '/what-we-do/']) {
    test(`${path} on a short landscape phone: End, then Home`, async ({ page }) => {
      await page.setViewportSize({ width: 844, height: 390 });
      await page.goto(path);
      const header = page.locator('[data-header]');
      await page.mouse.move(400, 300);
      await expect(header).toHaveAttribute('data-tone', 'dark');
      await page.keyboard.press('End');
      await expect(header).toHaveAttribute('data-tone', 'light');
      // Chrome sometimes drops a Home pressed as its scroll to the end settles: press until at the top.
      await expect(async () => {
        await page.keyboard.press('Home');
        expect(await page.evaluate(() => scrollY)).toBe(0);
      }).toPass();
      await expect(header).toHaveAttribute('data-tone', 'dark');
    });
  }
});

test.describe('phone width', () => {
  for (const path of pages) {
    test(`${path} has no sideways scroll at 390px`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});
