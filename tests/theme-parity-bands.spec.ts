import { test, expect, type Page } from '@playwright/test';

// Theme parity (#85, fix round 2): the homepage's "How we add value" and
// "Latest Insights" paddings, and Culture's "Join our Community" heading, as
// live chesamel.com measured on 2 Dec 2026 (`measure.mjs / /culture/
// /insights/our-work/`).

const style = (page: Page, selector: string, prop: 'paddingTop' | 'paddingBottom' | 'fontSize' | 'width') =>
  page.locator(selector).first().evaluate((el, p) => getComputedStyle(el)[p], prop);

const pads = async (page: Page, selector: string) => [await style(page, selector, 'paddingTop'), await style(page, selector, 'paddingBottom')];

for (const path of ['/', '/insights/our-work/']) {
  test(`"How we add value" is padded live's 126px at 1440 and 390 (${path})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    expect(await pads(page, '[data-component="pillar-cards"]')).toEqual(['126px', '126px']);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await pads(page, '[data-component="pillar-cards"]')).toEqual(['126px', '126px']);
  });
}

test('the homepage’s "Latest Insights" is padded live’s 150/60px, 80/60px on phones', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const band = 'section[aria-labelledby="latest-insights"]';
  expect(await pads(page, band)).toEqual(['150px', '60px']);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await pads(page, band)).toEqual(['80px', '60px']);
});

test('Culture’s "Join our Community" is Heading 2 in live’s 512px column; the newsletter’s heading stays 42px', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/culture/');
  const join = page.getByRole('heading', { name: 'Join our Community' });
  expect(await join.evaluate((el) => getComputedStyle(el).fontSize)).toBe('52px');
  expect(await join.evaluate((el) => getComputedStyle(el.closest('hgroup')!).width)).toBe('512px');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(Number.parseFloat(await join.evaluate((el) => getComputedStyle(el).fontSize))).toBeCloseTo(44.5831, 2);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const connect = page.getByRole('heading', { name: 'Connect with us' });
  expect(await connect.evaluate((el) => getComputedStyle(el).fontSize)).toBe('42px');
  expect(await connect.evaluate((el) => getComputedStyle(el.closest('hgroup')!).width)).toBe('329px');
});
