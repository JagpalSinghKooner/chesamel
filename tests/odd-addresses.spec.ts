// Odd addresses stay on the site and keep the page working (#1186, security
// review #1134, findings L6 and L7).
import { expect, test } from '@playwright/test';

test('a listing address starting with two slashes redirects on-site, to the listing itself', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  // Our local server answers `//insights/blog/` with the 404 page; a host
  // that folds the slashes serves the listing there, so serve it here too.
  await page.route(`${origin}//insights/blog/*`, async (route) => {
    const listing = await route.fetch({ url: `${origin}/insights/blog/` });
    await route.fulfill({ response: listing });
  });
  await page.goto(`${origin}//insights/blog/?a_services=hybrid-workforce`);
  await expect(page).toHaveURL(`${origin}/insights/blog/?pillar=hybrid-workforce`);
});

test('a listing page keeps its own page address when only a filter is translated', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.goto(`${origin}/insights/blog/page/2/?a_services=hybrid-workforce`);
  await expect(page).toHaveURL(`${origin}/insights/blog/page/2/?pillar=hybrid-workforce`);
});

for (const sort of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'x"]', 'a\\']) {
  test(`?sort=${sort} shows the default order and names no option`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/careers/');
    const region = page.getByRole('region', { name: 'Current Job Opportunities' });
    const newest = await region.locator('[data-roles-grid] h3').allTextContents();
    await page.goto(`/careers/?sort=${encodeURIComponent(sort)}`);
    await expect(region.locator('[data-roles-grid] h3')).toHaveText(newest);
    await expect(region.getByRole('button', { name: /^Sorting:/ })).toHaveAccessibleName('Sorting:');
    expect(errors).toEqual([]);
  });
}
