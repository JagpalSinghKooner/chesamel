// Careers' "Sorting" control and "Query Found" count (#69), as on live.
// Live's orders, read from chesamel.com/careers/?sort=<value> on 2 Dec 2026.
import { expect, test, type Page } from '@playwright/test';

const ABM = 'Account Based Marketing Manager (ABM)';
const CLIENT = 'Client Services & Social Media Programme Manager';
const SOCIAL = 'Social Media Project Manager- EMEA';
const DIRECTOR = 'Account Director';

const orders = [
  { value: 'new', label: 'New', titles: [ABM, CLIENT, SOCIAL, DIRECTOR] },
  { value: 'old', label: 'Old', titles: [DIRECTOR, SOCIAL, CLIENT, ABM] },
  { value: 'title-az', label: 'A-Z', titles: [ABM, DIRECTOR, CLIENT, SOCIAL] },
  { value: 'title-za', label: 'Z-A', titles: [SOCIAL, CLIENT, DIRECTOR, ABM] },
];

const region = (page: Page) => page.getByRole('region', { name: 'Current Job Opportunities' });
const toggle = (page: Page) => region(page).getByRole('button', { name: /^Sorting:/ });
const cardTitles = (page: Page) => region(page).locator('[data-roles-grid] h3');

test('Careers shows live\'s "Sorting: New" control and "Query Found: 4 results", newest first', async ({ page }) => {
  await page.goto('/careers/');
  await expect(toggle(page)).toHaveAccessibleName('Sorting: New');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  const count = region(page).locator('[data-roles-count]');
  await expect(count).toHaveText('Query Found: 4 results');
  await expect(count).toHaveAttribute('aria-live', 'polite');
  await expect(cardTitles(page)).toHaveText(orders[0].titles);
});

for (const order of orders) {
  test(`Sorting by ${order.label} loads ?sort=${order.value} and orders the cards as live`, async ({ page }) => {
    await page.goto('/careers/');
    await toggle(page).click();
    await expect(region(page).getByRole('link', { name: 'Z-A', exact: true })).toBeVisible();
    const options = region(page).getByRole('link', { name: /^(New|Old|A-Z|Z-A)$/ });
    await expect(options).toHaveText(['New', 'Old', 'A-Z', 'Z-A']);
    await region(page).getByRole('link', { name: order.label, exact: true }).click();
    await expect(page).toHaveURL(`/careers/?sort=${order.value}`);
    await expect(cardTitles(page)).toHaveText(order.titles);
    await expect(toggle(page)).toHaveAccessibleName(`Sorting: ${order.label}`);
    await expect(region(page).locator('[data-roles-count]')).toHaveText('Query Found: 4 results');
    await expect(region(page).locator(`[data-sort-option="${order.value}"]`)).toHaveAttribute('aria-current', 'true');
  });
}

test('An unknown ?sort= keeps the newest first and names no option, as live', async ({ page }) => {
  await page.goto('/careers/?sort=bogus');
  await expect(cardTitles(page)).toHaveText(orders[0].titles);
  await expect(toggle(page)).toHaveAccessibleName('Sorting:');
});

test('The Sorting control works from the keyboard: Enter opens, Tab reaches each option, Escape closes', async ({ page }) => {
  await page.goto('/careers/');
  await toggle(page).focus();
  await page.keyboard.press('Enter');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
  // The list fades in over 0.3s, as live's.
  await expect(region(page).getByRole('link', { name: 'New', exact: true })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(region(page).getByRole('link', { name: 'New', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle(page)).toBeFocused();
  // Closed, the options are out of the tab order.
  await page.keyboard.press('Tab');
  await expect(region(page).getByRole('link', { name: 'New', exact: true })).toHaveCount(0);
  // Leaving the open list by Tab closes it.
  await toggle(page).focus();
  await page.keyboard.press('Enter');
  await expect(region(page).getByRole('link', { name: 'Z-A', exact: true })).toBeVisible();
  for (let i = 0; i < 5; i++) await page.keyboard.press('Tab');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  // A click elsewhere closes it too.
  await expect(region(page).getByRole('link', { name: 'Z-A', exact: true })).toHaveCount(0);
  await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
  await page.locator('h1').click();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
});

for (const width of [1440, 390]) {
  test(`Sorting and the count sit where live has them at ${width}px`, async ({ page }) => {
    // The Section rises 2rem into place over 0.7s (global.css, scroll reveal),
    // so measure with motion off and read all three boxes in one frame.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/');
    const [c, n, g] = await region(page).evaluate((section) =>
      ['[data-sort-menu]', '[data-roles-count]', '[data-roles-grid]'].map((selector) => {
        const { x, y, width, height } = section.querySelector(selector)!.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );
    expect(c.height).toBe(56);
    if (width === 1440) {
      // Beside each other: the control 225px wide on the left, the count at the right edge.
      expect(c.width).toBeCloseTo(225, 0);
      expect(n.x + n.width).toBeCloseTo(g.x + g.width, 0);
      expect(g.y - (c.y + c.height)).toBeCloseTo(60, 0);
    } else {
      // Stacked: the control full width, the count 20px under it, the grid 60px under that.
      expect(c.width).toBeCloseTo(g.width, 0);
      expect(n.y - (c.y + c.height)).toBeCloseTo(20, 0);
      expect(g.y - (n.y + n.height)).toBeCloseTo(60, 0);
    }
  });
}

test('Culture\'s open roles have no Sorting control or count, as live', async ({ page }) => {
  await page.goto('/culture/');
  await expect(page.locator('[data-sort-menu]')).toHaveCount(0);
  await expect(page.locator('[data-roles-count]')).toHaveCount(0);
});
