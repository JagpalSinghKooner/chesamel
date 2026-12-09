import { test, expect, type Page } from '@playwright/test';

// #1055: on phones, a tapped homepage step card ("What's holding your business
// back?") glides into view over live's 3s linear. Measured on live / on
// 9 Dec 2026: `motion.mjs "--click=.swiper-slide:has(h3)" --widths=390 /`
// printed, after each tap, `ran: 2x <div#swiper-wrapper-… swiper-wrapper…>:
// transition transform 3000ms linear delay 0ms`.
// Interaction and structure only: no sizes (ADR-0015).

const band = (page: Page) => page.locator('section[aria-labelledby="holding-back"]');
const cards = (page: Page) => band(page).locator('[data-component="home-step"]');
const row = (page: Page) => band(page).locator('[data-slot="carousel-container"]');
// Tailwind's transition-transform lists transform with translate, scale and rotate.
const gliding = /^transform(, |$)/;

const inView = (page: Page, i: number) =>
  cards(page)
    .nth(i)
    .evaluate((e) => {
      const r = e.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth;
    });

// Taps the part of a card that shows, as a finger would, without Playwright
// scrolling it into view first.
async function tapShowing(page: Page, i: number) {
  const box = (await cards(page).nth(i).boundingBox())!;
  const viewport = page.viewportSize()!;
  const left = Math.max(box.x, 0);
  const right = Math.min(box.x + box.width, viewport.width);
  await page.touchscreen.tap((left + right) / 2, box.y + box.height / 2);
}

async function open(page: Page) {
  await page.goto('/');
  const slider = band(page).locator('[data-slider]');
  await slider.scrollIntoViewIfNeeded();
  await expect(slider).toHaveAttribute('data-ready', '');
}

test.describe('on touch at 390px', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('a tapped card glides into view over 3s linear, as live', async ({ page }) => {
    await open(page);
    expect(await inView(page, 1)).toBe(false);
    // At rest the row doesn't glide (#706: Embla measures it untransitioned).
    await expect(row(page)).toHaveCSS('transition-property', 'none');

    await tapShowing(page, 1);
    await expect(row(page)).toHaveCSS('transition-property', gliding);
    await expect(row(page)).toHaveCSS('transition-duration', /^3s(, 3s)*$/);
    await expect(row(page)).toHaveCSS('transition-timing-function', /^linear(, linear)*$/);
    // Still on its way a moment later, not jumped there.
    await page.waitForTimeout(500);
    expect(await inView(page, 1)).toBe(false);
    // In view once the glide ends, and the row stops gliding.
    await expect.poll(() => inView(page, 1), { timeout: 5000 }).toBe(true);
    await expect(row(page)).toHaveCSS('transition-property', 'none', { timeout: 5000 });
  });

  test('a drag still moves the row at once, without the 3s glide', async ({ page }) => {
    await open(page);
    await tapShowing(page, 1);
    await expect(row(page)).toHaveCSS('transition-property', gliding);
    // Touching the row again ends the glide, so a drag follows the finger.
    await row(page).dispatchEvent('touchstart', { touches: [{ identifier: 0, clientX: 200, clientY: 10 }] });
    await expect(row(page)).toHaveCSS('transition-property', 'none');
  });
});

test.describe('with reduced motion', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

  test('a tapped card comes into view without the glide', async ({ page }) => {
    await open(page);
    expect(await inView(page, 1)).toBe(false);
    await tapShowing(page, 1);
    await expect.poll(() => inView(page, 1)).toBe(true);
    await expect(row(page)).toHaveCSS('transition-property', 'none');
  });
});
