import { test, expect } from '@playwright/test';

// #741: the homepage's "Where we are" country list as live's. Below 1024px
// live's 13 countries sit in the text column under the Get in Touch button,
// in live's order, and only Qatar is a link (the Project Manager's option A
// on #740). From 1024px there is no list, as live. No sizes (ADR-0015).

const live = ['USA', 'UK', 'France', 'Spain', 'Portugal', 'Sweden', 'Netherlands', 'Bulgaria', 'Turkey', 'Saudi Arabia', 'Qatar', 'UAE', 'Japan'];

const band = (page: import('@playwright/test').Page) => page.getByRole('region', { name: 'Where we are' });

test.describe('phones', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

  test('lists live’s 13 countries in live’s order, and only Qatar is a link', async ({ page }) => {
    await page.goto('/');
    const list = band(page).getByRole('list', { name: 'Countries' });
    await expect(list).toBeVisible();
    await expect(list.getByRole('listitem')).toHaveText(live);
    const links = list.getByRole('link');
    await expect(links).toHaveCount(1);
    await expect(links).toHaveAccessibleName('Qatar');
    await expect(links).toHaveAttribute('href', '/ar/who-we-are/');
  });

  test('the list sits in the text column, under the Get in Touch button', async ({ page }) => {
    await page.goto('/');
    const button = band(page).getByRole('link', { name: 'Get in Touch' });
    const list = band(page).getByRole('list', { name: 'Countries' });
    await list.scrollIntoViewIfNeeded();
    const [b, l] = await Promise.all([button.boundingBox(), list.boundingBox()]);
    expect(l!.y).toBeGreaterThanOrEqual(b!.y + b!.height);
    expect(await list.evaluate((ul) => ul.parentElement!.contains(document.querySelector('#where-we-are')))).toBe(true);
  });
});

test.describe('wide screens', () => {
  for (const width of [1024, 1440]) {
    test(`shows no country list at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await expect(band(page).getByRole('list', { name: 'Countries' })).toBeHidden();
      await expect(band(page).getByRole('link', { name: 'Qatar' })).toHaveCount(0);
    });
  }
});
