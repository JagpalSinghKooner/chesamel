// Ticket 392: a light Slider's controls copy live's, measured on Our Approach
// (/who-we-are/) at 1440px and 390px: a 1px track across the rest of the row
// with a 4px Indigo thumb, 46px grey arrow buttons 14px apart, and a "1 / 4"
// counter that counts positions, shown from 768px.
import { expect, test, type Page } from '@playwright/test';

const approach = (page: Page) => page.locator('[data-component="section-cards"]', { hasText: 'Our Approach' }).locator('[data-slider]');

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/who-we-are/');
  const slider = approach(page);
  await slider.scrollIntoViewIfNeeded();
  await expect(slider).toHaveAttribute('data-ready', '');
  return slider;
}

const box = async (page: Page, slider: ReturnType<typeof approach>, selector: string) => (await slider.locator(selector).boundingBox())!;

test('at 1440px: live’s track, thumb, buttons and "1 / 4" counter', async ({ page }) => {
  const slider = await open(page, 1440);
  const counter = slider.locator('[data-slide-count]');
  await expect(counter).toBeVisible();
  // Five slides, two in view: four positions, as live's.
  await expect(counter).toHaveText('1 / 4');
  await expect(counter).toHaveCSS('font-size', '20px');
  await expect(counter).toHaveCSS('font-weight', '500');
  await expect(counter.locator('span')).toHaveCSS('color', 'rgb(61, 69, 77)');

  const prev = slider.getByRole('button', { name: 'Previous' });
  const next = slider.getByRole('button', { name: 'Next' });
  for (const button of [prev, next]) {
    await expect(button).toHaveCSS('width', '46px');
    await expect(button).toHaveCSS('height', '46px');
    await expect(button).toHaveCSS('background-color', 'rgba(217, 219, 222, 0.3)');
    await expect(button).toHaveCSS('border-top-width', '0px');
    await expect(button).toHaveCSS('border-top-left-radius', '1px');
    await expect(button.locator('[data-arrow]')).toHaveCSS('width', '16px');
  }
  // At the first position Previous is disabled but looks the same.
  await expect(prev).toBeDisabled();
  await expect(prev).toHaveCSS('opacity', '1');

  const row = await box(page, slider, '[data-controls]');
  const track = await box(page, slider, '[data-track]');
  const thumb = await box(page, slider, '[data-thumb]');
  const p = (await prev.boundingBox())!;
  const n = (await next.boundingBox())!;
  const c = (await counter.boundingBox())!;
  // Live: track x 80 to 1175 (1095 wide), 27px before Previous at 1202, Next ending at 1360.
  expect(track.x).toBe(row.x);
  expect(track.height).toBe(1);
  expect(Math.round(p.x - (track.x + track.width))).toBe(27);
  expect(Math.round(n.x + n.width)).toBe(Math.round(row.x + row.width));
  expect(Math.round(c.x - (p.x + p.width))).toBe(14);
  expect(Math.round(n.x - (c.x + c.width))).toBe(14);
  // The 4px thumb, centred on the track, as wide as the view's share: live's 420px of 1095.
  expect(thumb.height).toBe(4);
  const offCentre = await slider.evaluate((s) => {
    const [t, b] = ['[data-thumb]', '[data-track]'].map((q) => s.querySelector(q)!.getBoundingClientRect());
    return t.top + t.height / 2 - (b.top + b.height / 2);
  });
  expect(Math.abs(offCentre)).toBeLessThan(0.5);
  expect(Math.abs(thumb.width - 420.3)).toBeLessThan(2);
  await expect(slider.locator('[data-thumb]')).toHaveCSS('background-color', 'rgb(115, 66, 255)');
  await expect(slider.locator('[data-track]')).toHaveCSS('background-color', 'rgba(181, 186, 191, 0.6)');

  // Hovered, a button turns live's 50% grey over 0.3s.
  await next.hover();
  await expect(next).toHaveCSS('background-color', 'rgba(217, 219, 222, 0.5)');

  // The thumb slides along the track, keeping its width; at the end it meets the track's end.
  await next.click();
  await expect(counter).toHaveText('2 / 4');
  await expect.poll(async () => Math.round((await box(page, slider, '[data-thumb]')).x - track.x)).toBeGreaterThan(200);
  await page.keyboard.press('End');
  await expect(counter).toHaveText('4 / 4');
  await expect
    .poll(async () => {
      // The counter's "4" is wider than its "1", so measure the track again.
      const [t, k] = [await box(page, slider, '[data-thumb]'), await box(page, slider, '[data-track]')];
      return Math.abs(t.x + t.width - (k.x + k.width));
    })
    .toBeLessThan(0.5);
});

test('at 390px: no counter, buttons 14px apart, the track 15px before them', async ({ page }) => {
  const slider = await open(page, 390);
  await expect(slider.locator('[data-slide-count]')).toBeHidden();
  const track = await box(page, slider, '[data-track]');
  const p = (await slider.getByRole('button', { name: 'Previous' }).boundingBox())!;
  const n = (await slider.getByRole('button', { name: 'Next' }).boundingBox())!;
  expect(Math.round(n.x - (p.x + p.width))).toBe(14);
  expect(Math.round(p.x - (track.x + track.width))).toBe(15);
  // Live's thumb: 44px of a 230px track, one 351px slide of five.
  const thumb = await box(page, slider, '[data-thumb]');
  expect(Math.abs(thumb.width - 44)).toBeLessThan(2);
});
