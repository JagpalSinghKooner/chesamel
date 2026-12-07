import { test, expect, type Page } from '@playwright/test';
import { pages } from './pages';

// #220: the images a page loads before any scroll weigh at most 1 MB in all.
// Measured at the two widths every Design Brief uses, with no mouse move and
// no scroll, once the network has gone quiet.
const BUDGET = 1024 * 1024;
const WIDTHS = [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 },
];

async function firstLoadImages(page: Page, path: string) {
  const sizes = new Map<string, number>();
  const pending: Promise<void>[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() !== 'image') return;
    pending.push(
      response
        .body()
        .then((body) => {
          sizes.set(response.url(), body.length);
        })
        .catch(() => {}),
    );
  });
  await page.goto(path, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle');
  await Promise.all(pending);
  return sizes;
}

for (const path of pages) {
  for (const w of WIDTHS) {
    test(`${path} at ${w.name} loads at most 1 MB of images before any scroll`, async ({ page }) => {
      await page.setViewportSize({ width: w.width, height: w.height });
      const sizes = await firstLoadImages(page, path);
      const total = [...sizes.values()].reduce((a, b) => a + b, 0);
      const list = [...sizes.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([url, size]) => `${Math.round(size / 1024)} KB ${new URL(url).pathname}`)
        .join('\n');
      console.log(`image-weight ${path} ${w.name} ${Math.round(total / 1024)} KB`);
      expect(total, `${path} at ${w.name} loads ${Math.round(total / 1024)} KB of images:\n${list}`).toBeLessThanOrEqual(BUDGET);
    });
  }
}
