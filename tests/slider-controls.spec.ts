// Ticket 392: a light Slider's controls copy live's, measured on Our Approach
// (/who-we-are/) at 1440px and 390px: a track across the rest of the row with
// an Indigo thumb, grey arrow buttons, and a "1 / 4" counter that counts
// positions, shown from 768px.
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
  await expect(counter).toHaveCSS('font-weight', '500');
  await expect(counter.locator('span')).toHaveCSS('color', 'rgb(61, 69, 77)');

  const prev = slider.getByRole('button', { name: 'Previous' });
  const next = slider.getByRole('button', { name: 'Next' });
  for (const button of [prev, next]) {
    await expect(button).toHaveCSS('background-color', 'rgba(217, 219, 222, 0.3)');
  }
  // At the first position Previous is disabled but looks the same.
  await expect(prev).toBeDisabled();
  await expect(prev).toHaveCSS('opacity', '1');

  const row = await box(page, slider, '[data-controls]');
  const track = await box(page, slider, '[data-track]');
  const p = (await prev.boundingBox())!;
  const n = (await next.boundingBox())!;
  const c = (await counter.boundingBox())!;
  // The track starts the row, then Previous, the counter and Next, which ends the row.
  expect(track.x).toBe(row.x);
  expect(p.x).toBeGreaterThanOrEqual(track.x + track.width);
  expect(Math.abs(n.x + n.width - (row.x + row.width))).toBeLessThanOrEqual(1);
  expect(c.x).toBeGreaterThanOrEqual(p.x + p.width);
  expect(n.x).toBeGreaterThanOrEqual(c.x + c.width);
  // The thumb is centred on the track.
  const offCentre = await slider.evaluate((s) => {
    const [t, b] = ['[data-thumb]', '[data-track]'].map((q) => s.querySelector(q)!.getBoundingClientRect());
    return t.top + t.height / 2 - (b.top + b.height / 2);
  });
  expect(Math.abs(offCentre)).toBeLessThan(0.5);
  await expect(slider.locator('[data-thumb]')).toHaveCSS('background-color', 'rgb(115, 66, 255)');
  await expect(slider.locator('[data-track]')).toHaveCSS('background-color', 'rgba(181, 186, 191, 0.6)');

  // Hovered, a button turns live's 50% grey over 0.3s.
  await next.hover();
  await expect(next).toHaveCSS('background-color', 'rgba(217, 219, 222, 0.5)');

  // The thumb slides along the track; at the end it meets the track's end.
  await next.click();
  await expect(counter).toHaveText('2 / 4');
  await expect.poll(async () => (await box(page, slider, '[data-thumb]')).x - track.x).toBeGreaterThan(1);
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

test('at 390px: no counter, the track before Previous, then Next', async ({ page }) => {
  const slider = await open(page, 390);
  await expect(slider.locator('[data-slide-count]')).toBeHidden();
  const track = await box(page, slider, '[data-track]');
  const p = (await slider.getByRole('button', { name: 'Previous' }).boundingBox())!;
  const n = (await slider.getByRole('button', { name: 'Next' }).boundingBox())!;
  expect(n.x).toBeGreaterThanOrEqual(p.x + p.width);
  expect(p.x).toBeGreaterThanOrEqual(track.x + track.width);
});
