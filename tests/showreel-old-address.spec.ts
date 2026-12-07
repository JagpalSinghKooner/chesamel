// Live's Showreel is served at its old upload address, compressed under
// Cloudflare Pages' 25 MiB file limit by scripts/compress-video.mjs, and played
// on no page, as on live (#587: the Project Manager chose "serve it only at its
// old address, on no page, as live").
import { test, expect } from '@playwright/test';

const SHOWREEL = '/wp-content/uploads/2024/11/Showreel-final-V3.mp4';
/** Cloudflare Pages refuses a file of 25 MiB or more. */
const CLOUDFLARE_LIMIT = 25 * 1024 * 1024;

test('the Showreel answers at its old address, as a video under the file limit', async ({ request }) => {
  const response = await request.get(SHOWREEL, { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('video/mp4');
  const bytes = (await response.body()).length;
  expect(bytes).toBeGreaterThan(0);
  expect(bytes).toBeLessThan(CLOUDFLARE_LIMIT);
});

test('the homepage, the page it was uploaded for, does not play it', async ({ page }) => {
  expect((await page.goto('/', { waitUntil: 'domcontentloaded' }))?.status()).toBe(200);
  expect(await page.content()).not.toContain('Showreel');
});
