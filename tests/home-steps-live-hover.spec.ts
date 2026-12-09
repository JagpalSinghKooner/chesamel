import { test, expect, type Page } from '@playwright/test';

// #1054: the homepage's "What's holding your business back?" steps, as live's,
// with our AA grey number at rest (the Project Manager's option A, R2).
// Measured on live / on 9 Dec 2026:
// - A Playwright probe of live's `.counter` and `.expand` (#1054's comment of
//   9 Dec): at rest the number box is opaque rgb(20, 31, 38); hovered it fills
//   rgb(115, 66, 255), rgb(28, 178, 128) and rgb(223, 115, 240), one per card,
//   with a white number.
// - `motion.mjs "--select=.swiper-slide:has(h3)" --widths=1440 /` printed
//   `inside <span counter…>: color rgba(255, 255, 255, 0.2) -> rgb(255, 255, 255)`.
// - `measure.mjs --widths=1440,1024,768,640,390 /`: from 1024px the three
//   cards sit side by side, fixed; below that they slide, about 3/4 of a card
//   in view at 390, 2/3 at 640 and 1/2 at 768.
// Content, colours, interactions and structure only: no sizes (ADR-0015).

const band = (page: Page) => page.locator('section[aria-labelledby="holding-back"]');
const cards = (page: Page) => band(page).locator('[data-component="home-step"]');
const fills = ['rgb(115, 66, 255)', 'rgb(28, 178, 128)', 'rgb(223, 115, 240)'];

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/');
  const slider = band(page).locator('[data-slider]');
  await slider.scrollIntoViewIfNeeded();
  await expect(slider).toHaveAttribute('data-ready', '');
  await page.mouse.move(0, 0);
}

const numberBox = (page: Page, i: number) =>
  cards(page)
    .nth(i)
    .locator('[data-step-number]')
    .evaluate((e) => {
      const fill = e.querySelector('[data-step-fill]')!;
      const r = fill.getBoundingClientRect();
      return {
        box: getComputedStyle(e).backgroundColor,
        fill: r.width > 0 && r.height > 0 ? getComputedStyle(fill).backgroundColor : 'none',
        colour: getComputedStyle(e).color,
      };
    });

const inView = (page: Page, i: number) =>
  cards(page)
    .nth(i)
    .evaluate((e) => {
      const r = e.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth;
    });

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('at rest each number is our AA grey in live’s opaque box; hovered it fills in its card’s own colour with a white number', async ({ page }) => {
    await open(page, 1440);
    for (const i of [0, 1, 2]) {
      expect(await numberBox(page, i)).toEqual({ box: 'rgb(20, 31, 38)', fill: 'none', colour: 'rgb(134, 139, 147)' });
    }
    for (const i of [0, 1, 2]) {
      await cards(page).nth(i).hover();
      await expect.poll(() => numberBox(page, i)).toEqual({ box: 'rgb(20, 31, 38)', fill: fills[i], colour: 'rgb(255, 255, 255)' });
      // The other cards stay at rest.
      for (const j of [0, 1, 2].filter((j) => j !== i)) expect((await numberBox(page, j)).fill).toBe('none');
    }
    // Keyboard focus shows the same (R2).
    await page.mouse.move(0, 0);
    await cards(page).nth(2).focus();
    await expect.poll(() => numberBox(page, 2)).toEqual({ box: 'rgb(20, 31, 38)', fill: fills[2], colour: 'rgb(255, 255, 255)' });
  });

  for (const width of [1440, 1024]) {
    test(`at ${width}px the three cards sit side by side, fixed: no controls and no drag`, async ({ page }) => {
      await open(page, width);
      const boxes = await cards(page).evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right, top: r.top })));
      expect(boxes).toHaveLength(3);
      // Beside each other, in order, on one line, all in view.
      expect(boxes[0].right).toBeLessThanOrEqual(boxes[1].left);
      expect(boxes[1].right).toBeLessThanOrEqual(boxes[2].left);
      expect(new Set(boxes.map((b) => Math.round(b.top))).size).toBe(1);
      for (const i of [0, 1, 2]) expect(await inView(page, i)).toBe(true);
      await expect(band(page).locator('[data-controls]')).toBeHidden();

      // A mouse drag leaves them where they are.
      const card = (await cards(page).nth(1).boundingBox())!;
      await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
      await page.mouse.down();
      await page.mouse.move(card.x + card.width / 2 - 300, card.y + card.height / 2, { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(300);
      const after = await cards(page).evaluateAll((all) => all.map((e) => e.getBoundingClientRect().left));
      expect(after).toEqual(boxes.map((b) => b.left));
    });
  }

  for (const width of [768, 640, 390]) {
    test(`at ${width}px the cards slide, as live’s, with the third out of view`, async ({ page }) => {
      await open(page, width);
      await expect(band(page).locator('[data-controls]')).toBeVisible();
      expect(await inView(page, 0)).toBe(true);
      expect(await inView(page, 2)).toBe(false);
      await cards(page).nth(0).focus();
      await page.keyboard.press('End');
      await expect.poll(() => inView(page, 2)).toBe(true);
    });
  }
});
