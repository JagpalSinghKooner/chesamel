import { test, expect, type Page } from '@playwright/test';
import { palette } from '../src/data/theme';

// #1106: in the brand palette, the homepage's "What's holding your business
// back?" steps 02 and 03 fill live's green rgb(28, 178, 128) and pink
// rgb(223, 115, 240) under the white number when hovered or focused, as live
// (the Project Manager's answer on #1106); step 01 stays Indigo. Before, the
// brand palette set step-2 and step-3 to white, so the white number vanished
// in a white box. Colours and interactions only: no sizes (ADR-0015).

const band = (page: Page) => page.locator('section[aria-labelledby="holding-back"]');
const cards = (page: Page) => band(page).locator('[data-component="home-step"]');
const fills = ['rgb(115, 66, 255)', 'rgb(28, 178, 128)', 'rgb(223, 115, 240)'];

const numberBox = (page: Page, i: number) =>
  cards(page)
    .nth(i)
    .locator('[data-step-number]')
    .evaluate((e) => {
      const fill = e.querySelector('[data-step-fill]')!;
      const r = fill.getBoundingClientRect();
      return {
        fill: r.width > 0 && r.height > 0 ? getComputedStyle(fill).backgroundColor : 'none',
        colour: getComputedStyle(e).color,
      };
    });

test.use({ reducedMotion: 'reduce' });

// No visible change: the site is built with the live palette
// (src/data/theme.ts), whose step colours this ticket leaves as they were.
test('the site as built keeps the live palette and live’s step fills', async ({ page }) => {
  expect(palette).toBe('live');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'live');
  const slider = band(page).locator('[data-slider]');
  await slider.scrollIntoViewIfNeeded();
  await expect(slider).toHaveAttribute('data-ready', '');
  for (const i of [0, 1, 2]) {
    await cards(page).nth(i).hover();
    await expect.poll(() => numberBox(page, i)).toEqual({ fill: fills[i], colour: 'rgb(255, 255, 255)' });
  }
});

test('in the brand palette each hovered or focused step fills in its own colour under a white number', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.addStyleTag({ content: '*, ::before, ::after { transition: none !important; }' });
  await page.evaluate(() => {
    document.documentElement.dataset.palette = 'brand';
  });
  const slider = band(page).locator('[data-slider]');
  await slider.scrollIntoViewIfNeeded();
  await expect(slider).toHaveAttribute('data-ready', '');
  await page.mouse.move(0, 0);

  for (const i of [0, 1, 2]) {
    await cards(page).nth(i).hover();
    await expect.poll(() => numberBox(page, i)).toEqual({ fill: fills[i], colour: 'rgb(255, 255, 255)' });
  }
  // Keyboard focus shows the same (R2).
  await page.mouse.move(0, 0);
  await cards(page).nth(1).focus();
  await expect.poll(() => numberBox(page, 1)).toEqual({ fill: fills[1], colour: 'rgb(255, 255, 255)' });
});
