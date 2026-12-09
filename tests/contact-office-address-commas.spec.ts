import { test, expect } from '@playwright/test';

// #1142: Contact's "Our Other Locations" cards keep live's commas at the end
// of address lines, word for word (`node scripts/measure-live/text.mjs /contact/`).
test('Contact office cards show live’s address lines, commas included', async ({ page }) => {
  await page.goto('/contact/');
  for (const [country, lines] of [
    ['Qatar', ['Office 16, M floor', 'Workinton, Burj Alfardan, Doha', 'QATAR']],
    ['Saudi Arabia', ['6th Floor, Samama Tower, King Fahad Road,', 'Riyadh', 'SAUDI ARABIA']],
    ['USA', ['580 California Street,', 'San Francisco', 'CA 94104, USA']],
    ['Sweden', ['Kungsbro Strand 29,', 'Stockholm', '112 26, SWEDEN']],
  ] as const) {
    const address = page.locator(`[data-component="office-card"][data-office="${country}"]`).first().locator('address span');
    await expect(address).toHaveText([...lines]);
  }
});

// The Project Manager, 9 Dec 2026 (#1142): the JSON-LD street address drops
// the trailing comma the visible card keeps.
test('the office JSON-LD street addresses carry no trailing comma', async ({ page }) => {
  await page.goto('/contact/');
  const json = (await page.locator('script[type="application/ld+json"]').allTextContents()).join('\n');
  const streets = [...json.matchAll(/"streetAddress":\s*"([^"]*)"/g)].map((m) => m[1]);
  expect(streets).toEqual(expect.arrayContaining(['6th Floor, Samama Tower, King Fahad Road', '580 California Street', 'Kungsbro Strand 29']));
  for (const street of streets) expect(street).not.toMatch(/,\s*$/);
});
