// #94: a Team Member's "read full bio" opens and closes as live's does on
// /who-we-are/our-team/ (measured with scripts/measure-live/motion.mjs --click):
// in place under the label, its height animating over 300ms ease, the label
// and its 8 x 5 chevron darkening on hover over 300ms, the chevron never
// turning. Ours is a native <details>, so the keyboard opens and closes it too.
import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const card = (page: Page, name: string) =>
  page.locator('[data-teams]:visible').filter({ has: page.getByRole('heading', { name }) });

const height = (bio: Locator) => bio.evaluate((el) => el.getBoundingClientRect().height);

test('read full bio opens and closes by mouse, with no turn of the chevron', async ({ page }) => {
  await page.goto('/who-we-are/our-team/');
  const emma = card(page, 'Emma Cofie');
  const details = emma.locator('details');
  const summary = details.locator('summary');
  const bio = details.locator('.blog-body');
  await expect(details).not.toHaveAttribute('open');
  await expect(bio).toBeHidden();
  await summary.click();
  await expect(details).toHaveAttribute('open', '');
  await expect(bio).toBeVisible();
  await expect(bio).toContainText('Leading the delivery of digital and marketing solutions');
  await expect.poll(() => height(bio)).toBeGreaterThan(50);
  await expect(details.locator('svg')).toHaveCSS('transform', 'none');
  await summary.click();
  await expect(details).not.toHaveAttribute('open');
  await expect(bio).toBeHidden();
});

test('read full bio opens and closes by keyboard, with a focus outline', async ({ page }) => {
  await page.goto('/who-we-are/our-team/');
  const john = card(page, 'John Cofie');
  const details = john.locator('details');
  const summary = details.locator('summary');
  await summary.focus();
  await expect(summary).toBeFocused();
  await expect(summary).toHaveAccessibleName('read full bio of John Cofie');
  await page.keyboard.press('Enter');
  await expect(details).toHaveAttribute('open', '');
  await expect(details.locator('.blog-body')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(details).not.toHaveAttribute('open');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(summary).toBeFocused();
  await expect(summary).toHaveCSS('outline-style', 'solid');
});

test('an open bio has no WCAG AA violations', async ({ page }) => {
  await page.goto('/who-we-are/our-team/');
  for (const name of ['Emma Cofie', 'John Cofie']) await card(page, name).locator('summary').click();
  const results = await new AxeBuilder({ page })
    .include('[data-team-directory]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});

test('the bio animates its height over 300ms ease', async ({ page }) => {
  await page.goto('/who-we-are/our-team/');
  const details = card(page, 'Emma Cofie').locator('details');
  const style = await details.evaluate((el) => {
    const s = getComputedStyle(el, '::details-content');
    return { property: s.transitionProperty, duration: s.transitionDuration, easing: s.transitionTimingFunction };
  });
  expect(style.property.split(', ')[0]).toBe('block-size');
  expect(style.duration.split(', ')[0]).toBe('0.3s');
  expect(style.easing.split(', ')[0]).toBe('ease');
});

for (const [width, bioSize, bioLine] of [
  [1440, '20px', '30px'],
  [390, '14.4375px', '21.6562px'],
] as const) {
  test(`read full bio at ${width}px has live's sizes and colours`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/who-we-are/our-team/');
    const details = card(page, 'Emma Cofie').locator('details');
    const summary = details.locator('summary');
    const chevron = summary.locator('svg');
    await expect(summary).toHaveCSS('font-size', '16px');
    await expect(summary).toHaveCSS('line-height', '16px');
    await expect(summary).toHaveCSS('font-weight', '500');
    await expect(summary).toHaveCSS('transition-duration', '0.3s');
    await expect(summary).toHaveCSS('transition-timing-function', 'ease');
    await expect(summary).toHaveCSS('column-gap', '15px');
    // Both boxes read in one go, so a page still settling can't move one between reads.
    const { label: labelBox, chevron: box } = await summary.evaluate((el) => {
      const l = el.getBoundingClientRect();
      const c = el.querySelector('svg')!.getBoundingClientRect();
      return { label: { x: l.x, y: l.y, width: l.width }, chevron: { x: c.x, y: c.y, width: c.width, height: c.height } };
    });
    expect(box.width).toBe(8);
    expect(box.height).toBe(5);
    // Live's label is 108 x 16, the chevron 100px in and 6px down.
    expect(Math.round(labelBox.width)).toBe(108);
    expect(Math.round(box.x - labelBox.x)).toBe(100);
    // Centred in the 16px line: 5.5px, which the scripts round to 6.
    expect(Math.abs(box.y - labelBox.y - 5.5)).toBeLessThanOrEqual(0.5);
    // Live's chevron rests in its quiet grey and darkens with the label.
    await expect(chevron).toHaveCSS('color', 'rgb(127, 132, 140)');
    await summary.hover();
    await expect(summary).toHaveCSS('color', 'rgb(20, 31, 38)');
    await expect(chevron).toHaveCSS('color', 'rgb(20, 31, 38)');
    await summary.click();
    const p = details.locator('.blog-body p').first();
    await expect(p).toHaveCSS('font-size', bioSize);
    // The built CSS keeps a token's rem to six significant digits (#85), so compare to two decimals.
    const lineHeight = await p.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
    expect(lineHeight).toBeCloseTo(parseFloat(bioLine), 2);
    await expect(p).toHaveCSS('font-weight', '500');
    // 16px from the label's foot to the bio's first line, inside the part that opens.
    await expect.poll(() => height(details.locator('.blog-body'))).toBeGreaterThan(50);
    const gap = await details.evaluate((el) => {
      const label = el.querySelector('summary')!.getBoundingClientRect();
      return el.querySelector('.blog-body p')!.getBoundingClientRect().y - label.bottom;
    });
    expect(Math.round(gap)).toBe(16);
  });
}
