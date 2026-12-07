import { expect, test } from '@playwright/test';
import { findViolations } from '../scripts/check-toolkit';

// #564: the homepage's "Where we are" world map is drawn inline (ADR-0005's
// one picture exception, #629), so each of its 360 grey office-country dots
// turns Lime under the pointer, as live's. Read on chesamel.com, 7 Dec 2026:
// `node scripts/measure-live/motion.mjs --select=path.USA /` printed
// `360x <path USA> "": transition fill 0.3s ease delay 0s` and, hovered,
// `fill rgb(127, 132, 140) -> rgb(194, 240, 15)`; `colours.mjs /` printed
// `svg-fill 37,55,65  x2546` for the land dots.
// #647: live's map sits under the text above it, inside its band.

test('WhereWeAre may draw its map inline, and nothing else on the homepage may', () => {
  const svg = '<svg viewBox="0 0 1 1"></svg>';
  expect(findViolations('src/components/organisms/home/WhereWeAre.astro', svg)).toEqual([]);
  expect(findViolations('src/components/organisms/home/LatestInsights.astro', svg).map((v) => v.rule)).toEqual(['inline-svg']);
});

for (const width of [390, 1024, 1440]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('the map is inline, with live\'s dots, and a grey dot turns Lime on hover', async ({ page }) => {
      await page.goto('/');
      const map = page.locator('svg[data-world-map]');
      await map.scrollIntoViewIfNeeded();
      await expect(map).toHaveAttribute('aria-hidden', 'true');
      const counts = await map.evaluate((svg) => {
        const fills = [...svg.querySelectorAll('circle')].map((c) => getComputedStyle(c).fill);
        return {
          land: fills.filter((f) => f === 'rgb(37, 55, 65)').length,
          grey: fills.filter((f) => f === 'rgb(127, 132, 140)').length,
          all: fills.length,
        };
      });
      expect(counts).toEqual({ land: 2546, grey: 360, all: 2906 });

      const dot = page.locator('[data-office-dots] > circle').nth(180);
      expect(await dot.evaluate((c) => getComputedStyle(c).transitionDuration)).toBe('0.3s');
      expect(await dot.evaluate((c) => getComputedStyle(c).transitionTimingFunction)).toBe('ease');
      await dot.hover();
      await expect.poll(() => dot.evaluate((c) => getComputedStyle(c).fill)).toBe('rgb(194, 240, 15)');
      // Only the dot under the pointer turns Lime.
      const other = page.locator('[data-office-dots] > circle').nth(0);
      expect(await other.evaluate((c) => getComputedStyle(c).fill)).toBe('rgb(127, 132, 140)');
      await page.mouse.move(0, 0);
      await expect.poll(() => dot.evaluate((c) => getComputedStyle(c).fill)).toBe('rgb(127, 132, 140)');
    });

    test('the map sits under the text, inside its band', async ({ page }) => {
      await page.goto('/');
      const m = await page.evaluate(() => {
        const map = document.querySelector('svg[data-world-map]');
        const band = map?.closest('section');
        const above = map?.previousElementSibling;
        if (!map || !band || !above) return null;
        const r = map.getBoundingClientRect();
        const b = band.getBoundingClientRect();
        // The lowest box above the map: the text column, or the country list under it.
        const bottoms = [...above.querySelectorAll('*')].map((e) => e.getBoundingClientRect()).filter((x) => x.height > 0).map((x) => x.bottom);
        return { above: r.top - Math.max(...bottoms), below: b.bottom - r.bottom };
      });
      expect(m, 'no world map').not.toBeNull();
      expect(m!.above).toBeGreaterThanOrEqual(-1);
      expect(m!.below).toBeGreaterThanOrEqual(-1);
    });
  });
}
