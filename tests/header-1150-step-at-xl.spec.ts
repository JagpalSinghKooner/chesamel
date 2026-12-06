import { test, expect } from '@playwright/test';

// Live's header steps at 1150px (its logo to 12.5% of the row, its nav 5% of
// the row after the logo, 12px either side of each label). That width has no
// Tailwind breakpoint, so ours takes the step at xl, 1280px, where it takes
// live's 1280px rule (the Project Manager's answer on ticket 502, R4). From
// 1150px to 1279px ours keeps its rule from below 1150px. Ours, measured with
// `node scripts/measure-live/measure.mjs --ours --widths=1149,1150,1279,1280 /what-we-do/`
// on 6 Dec 2026: the logo `114x33` at 1150px, `127x37` at 1279px, `144x42` at
// 1280px; the nav `x 202 … widths 119,120,90,160` at 1150px, `x 225` at
// 1279px, `x 302 … widths 143,144,112,186` at 1280px.
const cases = [
  { width: 1150, logo: 114, x: 202, widths: [119, 120, 90, 160], font: '15px' },
  { width: 1279, logo: 127, x: 225, widths: [119, 120, 90, 160], font: '15px' },
  { width: 1280, logo: 144, x: 302, widths: [143, 144, 112, 186], font: '16px' },
];

for (const c of cases) {
  test(`header keeps live's 1150px step for xl: logo ${c.logo}px, nav at x ${c.x} at ${c.width}px`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: c.width, height: 900 });
    await page.goto('/what-we-do/');
    const header = page.locator('[data-header]');
    // Every box from one frame.
    const read = await header.evaluate((h) => {
      const logo = h.querySelector('[data-header-logo]')!.getBoundingClientRect();
      const labels = [...h.querySelectorAll<HTMLElement>('nav[aria-label="Main"] button[data-nav-toggle]')]
        .filter((e) => e.offsetParent !== null)
        .map((e) => e.getBoundingClientRect())
        .map((r) => ({ x: Math.round(r.left), w: Math.round(r.width) }));
      return { logo: Math.round(logo.width), labels };
    });
    expect(read.logo).toBe(c.logo);
    expect(read.labels.map((l) => l.w)).toEqual(c.widths);
    expect(read.labels[0].x).toBe(c.x);
    const first = page.locator('[data-header] nav[aria-label="Main"] button[data-nav-toggle]:visible').first();
    await expect(first).toHaveCSS('font-size', c.font);
  });
}
