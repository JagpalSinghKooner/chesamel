// Ticket 855: a Pillar's "Explore our Related Case Studies" slider shows
// live's dark cards (#854's Brief, re-measured with `colours.mjs --widths=1440
// /services/digital-transformation/ /services/investment-impact-transformation/`,
// 7 Dec 2026): a Black panel (20,31,38), a white title, a white tag outlined
// in the Pillar accent, a 10% grey arrow box that turns Indigo on hover, and
// live's own hand-picked Case Studies in live's order. Colours, order and
// behaviour only: sizes follow ADR-0015.
import { expect, test, type Page } from '@playwright/test';
import { pillarCaseStudies } from '../src/data/pillar-case-studies';

const slider = (page: Page) => page.locator('[data-component="case-study-slider"]');
const cards = (page: Page) => slider(page).locator('a[data-component="case-study-card"]');

test.use({ reducedMotion: 'reduce' });

for (const [pillar, slugs] of Object.entries(pillarCaseStudies)) {
  test(`${pillar}: live's Case Studies, in live's order`, async ({ page }) => {
    await page.goto(`/services/${pillar}/`);
    const hrefs = await cards(page).evaluateAll((links) => links.map((a) => a.getAttribute('href')));
    expect(hrefs).toEqual(slugs.map((slug) => `/case-studies/${slug}/`));
  });
}

test('the counter counts live’s positions, and two cards hide the controls', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [pillar, count] of [
    ['digital-transformation', '1 / 2'],
    ['hybrid-workforce', '1 / 7'],
  ]) {
    await page.goto(`/services/${pillar}/`);
    const s = slider(page).locator('[data-slider]');
    await s.scrollIntoViewIfNeeded();
    await expect(s).toHaveAttribute('data-ready', '');
    await expect(s.locator('[data-slide-count]')).toHaveText(count);
  }
  await page.goto('/services/investment-impact-transformation/');
  const s = slider(page).locator('[data-slider]');
  await s.scrollIntoViewIfNeeded();
  await expect(s).toHaveAttribute('data-ready', '');
  await expect(s.locator('[data-controls]')).toBeHidden();
});

test('dark panel, white title, white tag in the accent outline, arrow box turning Indigo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/services/digital-transformation/');
  const card = cards(page).first();
  await card.scrollIntoViewIfNeeded();
  const panel = card.locator('[data-panel="dark"]');
  await expect(panel).toHaveCSS('background-color', 'rgb(20, 31, 38)');
  await expect(card).toHaveCSS('border-top-color', 'rgb(217, 219, 222)');
  await expect(card.getByRole('heading')).toHaveCSS('color', 'rgb(255, 255, 255)');
  // Live prints only the tag and the title: no client line.
  await expect(panel.locator('p')).toHaveCount(1);

  const tag = card.locator('[data-tag]');
  await expect(tag).toHaveText('Digital Transformation');
  await expect(tag).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(tag).toHaveCSS('border-top-color', 'rgb(36, 173, 235)');
  await expect(tag).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

  const box = card.locator('[data-arrow-box]');
  await expect(box).toBeVisible();
  await expect(box).toHaveCSS('background-color', 'rgba(181, 186, 191, 0.1)');
  await expect(box).toHaveCSS('color', 'rgb(255, 255, 255)');

  await card.hover();
  await expect(box).toHaveCSS('background-color', 'rgb(115, 66, 255)');
  await expect(tag).toHaveCSS('background-color', 'rgb(36, 173, 235)');
  // R2: dark text on the filled tag, which white fails on the accent.
  await expect(tag).toHaveCSS('color', 'rgb(20, 31, 38)');

  // Keyboard focus shows what hover shows.
  await page.mouse.move(0, 0);
  await card.focus();
  await expect(box).toHaveCSS('background-color', 'rgb(115, 66, 255)');
});

test('the tag sits at the panel’s end from 768px and its start on phones', async ({ page }) => {
  for (const [width, side] of [
    [1440, 'end'],
    [390, 'start'],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/services/digital-transformation/');
    const card = cards(page).first();
    await card.scrollIntoViewIfNeeded();
    const [panelBox, tagBox] = await card.evaluate((a) =>
      ['[data-panel="dark"]', '[data-tag]'].map((s) => a.querySelector(s)!.getBoundingClientRect().toJSON()),
    );
    // Which side of the panel the tag sits nearer to.
    const fromStart = tagBox.left - panelBox.left;
    const fromEnd = panelBox.right - tagBox.right;
    if (side === 'end') expect(fromEnd).toBeLessThan(fromStart);
    else expect(fromStart).toBeLessThan(fromEnd);
    // On phones the arrow box shows too, as live's.
    await expect(card.locator('[data-arrow-box]')).toBeVisible();
  }
});
