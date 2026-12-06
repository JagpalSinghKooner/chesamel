// Ticket 506: an Industry's "How we work" steps are live's half-image slider
// on Indigo, at the start of the Black experience band. Measured on live
// /industries/finance/ (`measure.mjs --widths=390,800,1024,1440,1920` and
// `motion.mjs`, 6 Dec 2026): at 1440px the slider runs from the screen's
// edge 618px wide, its photo 359px tall, the step heading 95px in and 60px
// under the photo, 46px arrow boxes (svgs at x 110 and 251, y 628 in the
// band) around a "1/3" counter, and the band 719px tall; at 390px the slider
// is the screen's width, its photo 300px, the text 40px in, and 35px boxes
// centred (svgs at x 139 and 236, y 496). The steps fade one at a time and
// don't loop.
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, width: number) {
  // Reduced motion: the steps swap at once, so nothing is read mid-fade.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/industries/finance/');
  const band = page.getByRole('region', { name: 'Helping finance grow' });
  const slider = band.getByRole('group', { name: 'How we work' });
  await slider.scrollIntoViewIfNeeded();
  await expect(slider).toHaveAttribute('data-ready', '');
  return { band, slider };
}

// Every box in one read, relative to the band, so they come from one frame.
const boxes = (band: ReturnType<Page['locator']>) =>
  band.evaluate((b) => {
    const top = b.getBoundingClientRect().top;
    const at = (el: Element | null) => {
      const r = el!.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y - top), width: Math.round(r.width), height: Math.round(r.height) };
    };
    const slider = b.querySelector('[data-step-slider]')!;
    const shown = slider.querySelector('[data-step]:not([data-inactive])')!;
    return {
      band: at(b),
      slider: at(slider),
      photo: at(shown.querySelector('img')),
      heading: at(shown.querySelector('h3')),
      previous: at(slider.querySelector('[data-previous]')),
      next: at(slider.querySelector('[data-next]')),
      previousArrow: at(slider.querySelector('[data-previous] svg')),
      nextArrow: at(slider.querySelector('[data-next] svg')),
    };
  });

test('at 1440px: live’s Indigo slider at the start of the Black band', async ({ page }) => {
  const { band, slider } = await open(page, 1440);
  await expect(band).toHaveCSS('background-color', 'rgb(20, 31, 38)');
  await expect(slider).toHaveCSS('background-color', 'rgb(115, 66, 255)');
  const b = await boxes(band);
  expect(b.band.height).toBe(719);
  expect(b.slider).toMatchObject({ x: 0, y: 0, width: 618 });
  expect(b.photo).toMatchObject({ x: 0, y: 0, width: 618, height: 359 });
  expect(b.heading).toMatchObject({ x: 95, y: 419 });
  expect(b.previous).toMatchObject({ x: 95, width: 46, height: 46 });
  expect(b.next).toMatchObject({ x: 236, width: 46, height: 46 });
  expect(b.previousArrow).toMatchObject({ x: 110, y: 628, width: 16 });
  expect(b.nextArrow).toMatchObject({ x: 251, y: 628, width: 16 });
  // The experience text starts at the centre line, 110px down, as live's.
  const eyebrow = (await band.getByText('/ our industry experience').boundingBox())!;
  expect(Math.round(eyebrow.x)).toBe(720);

  const heading = slider.locator('[data-step]:not([data-inactive]) h3');
  await expect(heading).toHaveCSS('font-size', '30px');
  await expect(heading).toHaveCSS('margin-bottom', '24px');
  await expect(slider.locator('[data-step]:not([data-inactive]) p')).toHaveCSS('font-size', '20px');
  const previous = slider.getByRole('button', { name: 'Previous' });
  await expect(previous).toHaveCSS('background-color', 'rgba(217, 219, 222, 0.1)');
  await expect(slider.locator('[data-slide-count]')).toHaveCSS('font-size', '20px');
});

test('at 390px: the slider is the screen’s width, its 35px boxes centred', async ({ page }) => {
  const { band } = await open(page, 390);
  const b = await boxes(band);
  expect(b.slider).toMatchObject({ x: 0, y: 0, width: 390 });
  expect(b.photo).toMatchObject({ width: 390, height: 300 });
  expect(b.heading).toMatchObject({ x: 40, y: 340 });
  expect(b.previous).toMatchObject({ width: 35, height: 35 });
  expect(b.previousArrow).toMatchObject({ x: 139, y: 496 });
  expect(b.nextArrow).toMatchObject({ x: 236, y: 496 });
  // Live's 24.4375px, Heading 3's phone token (24.4374px once rendered).
  const size = await band.locator('[data-step]:not([data-inactive]) h3').evaluate((h) => parseFloat(getComputedStyle(h).fontSize));
  expect(size).toBeCloseTo(24.4375, 2);
  await expect(band.locator('[data-slide-count]')).toHaveCSS('font-size', '16px');
});

test('one step at a time: the arrows and keys move it, and it doesn’t loop', async ({ page }) => {
  const { slider } = await open(page, 1440);
  const counter = slider.locator('[data-slide-count]');
  const previous = slider.getByRole('button', { name: 'Previous' });
  const next = slider.getByRole('button', { name: 'Next' });
  const shown = () => slider.locator('[data-step]:not([data-inactive]) h3');

  await expect(counter).toHaveText('1/ of 3');
  await expect(shown()).toHaveText(/Business deep dive/);
  // Only the step shown can be reached: the others are inert.
  await expect(slider.locator('[data-step][inert]')).toHaveCount(2);
  await expect(previous).toBeDisabled();
  // The disabled end looks the same, as live's.
  await expect(previous).toHaveCSS('opacity', '1');

  await next.click();
  await expect(shown()).toHaveText(/Finding solutions/);
  await expect(counter).toHaveText('2/ of 3');
  await expect(previous).toBeEnabled();

  await next.click();
  await expect(shown()).toHaveText(/Updating and adapting/);
  await expect(next).toBeDisabled();
  // Focus moves to Previous rather than dropping out of the slider.
  await expect(previous).toBeFocused();

  await page.keyboard.press('Home');
  await expect(shown()).toHaveText(/Business deep dive/);
  await page.keyboard.press('ArrowRight');
  await expect(shown()).toHaveText(/Finding solutions/);
  await page.keyboard.press('End');
  await expect(counter).toHaveText('3/ of 3');
});

test('the steps fade over live’s 0.3s ease-out', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/industries/finance/');
  const step = page.locator('[data-step]').first();
  await expect(step).toHaveCSS('transition-property', 'opacity');
  await expect(step).toHaveCSS('transition-duration', '0.3s');
  await expect(step).toHaveCSS('transition-timing-function', 'ease-out');
});
