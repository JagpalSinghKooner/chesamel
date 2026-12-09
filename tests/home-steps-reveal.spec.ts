import { test, expect, type Page } from '@playwright/test';

// #1031: the homepage's "What's holding your business back?" steps, as
// live's. Measured on live / on 8 Dec 2026:
// - `motion.mjs "--select=.swiper-slide:has(h3)" --shots /`: at rest a card
//   shows only its tag and heading; hovered, its text shows under the heading
//   and its number box turns Indigo with a white number (0.15s), the text
//   opening over 0.3s ease.
// - `motion.mjs "--select=h1" "--click=.swiper-slide:has(h3)" --widths=390 /`:
//   a tap shows the same, and it stays until something else is tapped.
// - `shots.mjs /` and `colours.mjs --widths=390 /`: at 390 the band shows only
//   a grey rgba(181, 186, 191, 0.6) track with an Indigo bar, no arrows and
//   no counter.
// Content, colours and behaviour only: no sizes (ADR-0015).

const band = (page: Page) => page.locator('section[aria-labelledby="holding-back"]');
const cards = (page: Page) => band(page).locator('[data-component="home-step"]');
const texts = [
  'We get to know your business in depth, so we can plan your unique transformation.',
  'We help you think outside your current limitations, and show you how to overcome these.',
  'We optimise our solutions in real-time, growing our offering as your business grows.',
];

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/');
  const slider = band(page).locator('[data-slider]');
  await slider.scrollIntoViewIfNeeded();
  await expect(slider).toHaveAttribute('data-ready', '');
  // Away from every card.
  await page.mouse.move(0, 0);
}

const shown = (page: Page, i: number) =>
  cards(page)
    .nth(i)
    .locator('[data-step-text]')
    .evaluate((e) => e.getBoundingClientRect().height > 0 && getComputedStyle(e).visibility !== 'hidden');

const numberBox = (page: Page, i: number) =>
  cards(page)
    .nth(i)
    .locator('[data-step-number]')
    .evaluate((e) => {
      const fill = e.querySelector('[data-step-fill]')!;
      const r = fill.getBoundingClientRect();
      return { fill: r.width > 0 && r.height > 0 ? getComputedStyle(fill).backgroundColor : 'none', colour: getComputedStyle(e).color };
    });

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const width of [1440, 390]) {
    test(`at ${width}px a card shows its tag and heading at rest, and its text when hovered or focused`, async ({ page }) => {
      await open(page, width);
      await expect(cards(page)).toHaveCount(3);
      const first = cards(page).nth(0);
      await expect(first).toContainText('/ change');
      await expect(first.getByRole('heading', { level: 3 })).toHaveText('Evolving the way you work');
      // The text is there for screen readers at rest, but not shown.
      await expect(first.locator('[data-step-text]')).toHaveText(texts[0]);
      for (const i of [0, 1, 2]) expect(await shown(page, i)).toBe(false);
      expect((await numberBox(page, 0)).fill).toBe('none');

      await first.hover();
      await expect.poll(() => shown(page, 0)).toBe(true);
      await expect.poll(() => numberBox(page, 0)).toEqual({ fill: 'rgb(115, 66, 255)', colour: 'rgb(255, 255, 255)' });
      expect(await shown(page, 1)).toBe(false);

      await page.mouse.move(0, 0);
      await expect.poll(() => shown(page, 0)).toBe(false);

      // Keyboard focus shows what hover shows (R2).
      await first.focus();
      await expect.poll(() => shown(page, 0)).toBe(true);
      await expect.poll(() => numberBox(page, 0)).toEqual({ fill: 'rgb(115, 66, 255)', colour: 'rgb(255, 255, 255)' });
      await page.keyboard.press('Tab');
      await expect(cards(page).nth(1)).toBeFocused();
      await expect.poll(() => shown(page, 1)).toBe(true);
      await expect.poll(() => shown(page, 0)).toBe(false);
    });
  }

  test('at 390px only live’s track shows under the cards, and the keyboard still moves the slider', async ({ page }) => {
    await open(page, 390);
    const controls = band(page).locator('[data-controls]');
    await expect(controls).toBeVisible();
    await expect(band(page).locator('[data-carousel-previous], [data-carousel-next], [data-slide-count]')).toHaveCount(0);
    await expect(controls.locator('[data-progress]').locator('..')).toHaveCSS('background-color', 'rgba(181, 186, 191, 0.6)');
    await expect(controls.locator('[data-progress]')).toHaveCSS('background-color', 'rgb(115, 66, 255)');

    const inView = (i: number) =>
      cards(page)
        .nth(i)
        .evaluate((e) => {
          const r = e.getBoundingClientRect();
          return r.left >= 0 && r.right <= innerWidth;
        });
    expect(await inView(1)).toBe(false);
    await cards(page).nth(0).focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => inView(1)).toBe(true);
    await page.keyboard.press('Home');
    await expect.poll(() => inView(0)).toBe(true);
  });

  test('at 1440px all three cards fit, so no controls show', async ({ page }) => {
    await open(page, 1440);
    await expect(band(page).locator('[data-controls]')).toBeHidden();
  });
});

test.describe('on touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('a tap shows the card’s text and Indigo number box until another card is tapped, as live', async ({ page }) => {
    await page.goto('/');
    const slider = band(page).locator('[data-slider]');
    await slider.scrollIntoViewIfNeeded();
    await expect(slider).toHaveAttribute('data-ready', '');
    expect(await shown(page, 0)).toBe(false);
    await cards(page).nth(0).tap();
    await expect.poll(() => shown(page, 0)).toBe(true);
    await expect.poll(() => numberBox(page, 0)).toEqual({ fill: 'rgb(115, 66, 255)', colour: 'rgb(255, 255, 255)' });
    await band(page).getByRole('heading', { level: 2 }).tap();
    await expect.poll(() => shown(page, 0)).toBe(false);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('hovering or focusing a card still shows its text', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await cards(page).nth(2).scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    expect(await shown(page, 2)).toBe(false);
    await cards(page).nth(2).hover();
    await expect.poll(() => shown(page, 2)).toBe(true);
    await page.mouse.move(0, 0);
    await cards(page).nth(1).focus();
    await expect.poll(() => shown(page, 1)).toBe(true);
  });
});
