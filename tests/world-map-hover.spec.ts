import { expect, test } from '@playwright/test';
import { findViolations } from '../scripts/check-toolkit';

// #564: the homepage's "Where we are" world map is drawn inline (ADR-0005's
// one picture exception, #629), so each of its 360 grey office-country dots
// turns Lime under the pointer, as live's. Read on chesamel.com, 7 Dec 2026:
// `node scripts/measure-live/motion.mjs --select=path.USA /` printed
// `360x <path USA> "": transition fill 0.3s ease delay 0s` and, hovered,
// `fill rgb(127, 132, 140) -> rgb(194, 240, 15)`; `colours.mjs /` printed
// `svg-fill 37,55,65  x2546` for the land dots.
// #647: live's map sits 80px under the text above it and ends 24px above the
// band's foot (`measure.mjs /` at 1440: map `svg 80,403 1280x738` in a band
// 1165 tall, the text column padded 80px below; at 390: `svg 20,673 351x202`
// in a band 898 tall).

test('WhereWeAre may draw its map inline, and nothing else on the homepage may', () => {
  const svg = '<svg viewBox="0 0 1 1"></svg>';
  expect(findViolations('src/components/organisms/home/WhereWeAre.astro', svg)).toEqual([]);
  expect(findViolations('src/components/organisms/home/LatestInsights.astro', svg).map((v) => v.rule)).toEqual(['inline-svg']);
});

// Live's map top from the band's top (`measure.mjs --widths=1920,1024 /` and
// `measure.mjs /`, 7 Dec 2026): the button sits 2vw under the text, so it
// and the map land here. 390px is left out: live's country list sits above
// the map there (a follow-up). So is 1024px (live 378px): live's heading and
// text are fluid there (49.86px and 18.4px), ours keep Tailwind's steps (#85),
// so the text above the map is taller; the 80px gap itself is checked below.
for (const [width, top] of [
  [1440, 403],
  [1920, 411],
]) {
  test(`at ${width}px the map's top is live's ${top}px from the band's top`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const at = await page.evaluate(() => {
      const map = document.querySelector('svg[data-world-map]');
      const band = map?.closest('section');
      return map && band ? map.getBoundingClientRect().top - band.getBoundingClientRect().top : null;
    });
    expect(at, 'no world map').not.toBeNull();
    expect(Math.abs(at! - top)).toBeLessThanOrEqual(2);
  });
}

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

    test('the map sits live\'s 80px under the text and 24px above the band\'s foot', async ({ page }) => {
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
        return { above: r.top - Math.max(...bottoms), below: b.bottom - r.bottom, width: r.width, height: r.height };
      });
      expect(m, 'no world map').not.toBeNull();
      expect(m!.above).toBeCloseTo(80, 0);
      expect(Math.abs(m!.below - 24)).toBeLessThanOrEqual(2);
      expect(m!.height).toBeCloseTo((m!.width * 624) / 1082, 0);
    });
  });
}
