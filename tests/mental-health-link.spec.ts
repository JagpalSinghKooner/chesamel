// Two Blog Posts link to Mental Health in the Workplace at its News address,
// not the old one that 301s there (#234). Only the link target changed: the
// link text is the same, so nothing on the page looks different.
import { test, expect } from '@playwright/test';

const target = '/news/mental-health-in-the-workplace/';

const links = [
  { post: '/mental-health-at-work/', text: 'Mental Health in the Workplace' },
  { post: '/allow-flexible-working-hours-employees/', text: 'mental and physical health' },
];

for (const { post, text } of links) {
  test(`${post} links "${text}" to the News address`, async ({ page }) => {
    expect((await page.goto(post, { waitUntil: 'domcontentloaded' }))?.status()).toBe(200);
    const link = page.locator('main a', { hasText: text });
    await expect(link).toHaveCount(1);
    await expect(link).toHaveText(text);
    await expect(link).toHaveAttribute('href', target);
    await expect(page.locator('main a[href="/mental-health-in-the-workplace/"]')).toHaveCount(0);
  });
}

test('the News address answers without a redirect', async ({ request }) => {
  const response = await request.get(target, { maxRedirects: 0 });
  expect(response.status()).toBe(200);
});
