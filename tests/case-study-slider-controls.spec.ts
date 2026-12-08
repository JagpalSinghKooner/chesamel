// Ticket 602: the dark Case Study slider's controls copy live's colours and
// hover, measured on /industries/finance/ (`colours.mjs`, `motion.mjs`): grey
// boxes rgba(217,219,222,0.1) with no border, 0.2 hovered over 0.3s ease,
// off-white arrows, a grey track rgba(181,186,191,0.6) with an Indigo bar
// (`shots.mjs`), and a "1 / 2"
// counter that counts positions, grey with the current number off-white,
// shown from 768px. Colours only: sizes follow ADR-0015.
import { expect, test, type Page } from '@playwright/test';

const slider = (page: Page) => page.locator('[data-component="case-study-slider"] [data-slider]');

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/industries/finance/');
  const s = slider(page);
  await s.scrollIntoViewIfNeeded();
  await expect(s).toHaveAttribute('data-ready', '');
  return s;
}

test('at 1440px: live’s grey boxes, off-white arrows, grey track and "1 / 2" counter', async ({ page }) => {
  const s = await open(page, 1440);
  const prev = s.getByRole('button', { name: 'Previous' });
  const next = s.getByRole('button', { name: 'Next' });
  for (const button of [prev, next]) {
    await expect(button).toHaveCSS('border-top-width', '0px');
    await expect(button).toHaveCSS('color', 'rgb(245, 245, 245)');
    await expect(button).toHaveCSS('transition-duration', '0.3s');
    await expect(button).toHaveCSS('transition-timing-function', 'ease');
  }
  await expect(next).toHaveCSS('background-color', 'rgba(217, 219, 222, 0.1)');
  // At the start Previous is disabled but looks the same, as live's.
  await expect(prev).toBeDisabled();
  await expect(prev).toHaveCSS('opacity', '1');

  await next.hover();
  await expect(next).toHaveCSS('background-color', 'rgba(217, 219, 222, 0.2)');

  await expect(s.locator('[data-progress]').locator('..')).toHaveCSS('background-color', 'rgba(181, 186, 191, 0.6)');
  await expect(s.locator('[data-progress]')).toHaveCSS('background-color', 'rgb(115, 66, 255)');

  // Three Case Studies, two in view: two positions, as live's.
  const counter = s.locator('[data-slide-count]');
  await page.mouse.move(0, 0);
  await expect(counter).toBeVisible();
  await expect(counter).toHaveText('1 / 2');
  await expect(counter).toHaveCSS('color', 'rgb(181, 186, 191)');
  await expect(counter).toHaveCSS('font-weight', '500');
  await expect(counter.locator('span')).toHaveCSS('color', 'rgb(245, 245, 245)');
  await next.click();
  await expect(counter).toHaveText('2 / 2');
});

test('the counter shows from 768px, as live’s, and hides below', async ({ page }) => {
  let s = await open(page, 768);
  await expect(s.locator('[data-slide-count]')).toBeVisible();
  s = await open(page, 767);
  await expect(s.getByRole('button', { name: 'Next' })).toBeVisible();
  await expect(s.locator('[data-slide-count]')).toBeHidden();
});

test('other dark sliders keep their outlined controls', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // What We Do's delivery models. The homepage's steps took live's track
  // alone (#1031), so they have no arrows to check.
  await page.goto('/what-we-do/');
  const next = page.locator('[data-controls][data-look="outline"] [data-carousel-next]').first();
  await expect(next).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(next).toHaveCSS('color', 'rgb(255, 255, 255)');
});
