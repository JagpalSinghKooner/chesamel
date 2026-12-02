import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ARBITRARY_ALLOWED, findViolations, themeTextSizes } from '../scripts/check-toolkit';
import { typeSizes } from '../src/lib/type-sizes';
import { cn } from '../src/lib/utils';
import { pages } from './pages';

// Theme parity (#65, #85, ADR-0008): live's type sizes, paddings and Pillar
// fills, through Tailwind's classes or named theme tokens, never an
// arbitrary value. Sizes measured on live chesamel.com on 2 Dec 2026.

// The size in px. Compared to two decimals: the built CSS keeps a token's rem
// to six significant digits, so live's 44.5831px comes out 44.583px.
const fontSize = async (page: Page, selector: string) =>
  Number.parseFloat(await page.locator(selector).first().evaluate((el) => getComputedStyle(el).fontSize));
const expectSize = async (page: Page, selector: string, px: string) => expect(await fontSize(page, selector), selector).toBeCloseTo(Number.parseFloat(px), 2);

test.describe('body text is live’s: 20px from 1024px, 14.44px on phones', () => {
  for (const path of pages) {
    test(`${path} at 1440 and 390`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(path);
      await expectSize(page, 'body', '20px');
      await expectSize(page, 'main', '20px');
      await page.setViewportSize({ width: 390, height: 844 });
      await expectSize(page, 'body', '14.4375px');
    });
  }
});

// Live's value at 1440 and at 390 for each heading.
const headings: { path: string; selector: string; what: string; wide: string; phone: string }[] = [
  { path: '/', selector: 'h1', what: 'the homepage hero’s title', wide: '84px', phone: '48px' },
  { path: '/services/marketing-engine/', selector: 'h1', what: 'a Pillar hero’s title', wide: '82px', phone: '48.2544px' },
  { path: '/what-we-do/', selector: 'h1', what: 'a page hero’s title', wide: '82px', phone: '48.2544px' },
  { path: '/what-we-do/', selector: 'main h2', what: 'Heading 2', wide: '52px', phone: '44.5831px' },
  { path: '/flex-index-flexible-workforce-planning/', selector: 'h1', what: 'an Insight’s title', wide: '51.84px', phone: '33.4469px' },
  { path: '/flex-index-flexible-workforce-planning/', selector: '[data-meta]', what: 'an Insight’s meta row', wide: '20px', phone: '18.1456px' },
  { path: '/services/marketing-engine/', selector: '[data-component="quote-line"] blockquote', what: 'the pull quote', wide: '42px', phone: '32.7294px' },
  { path: '/insights/reports/', selector: '[data-component="report-card"] :is(h2, h3, h4)', what: 'a Report tile’s title', wide: '22px', phone: '20.1456px' },
];

for (const h of headings) {
  test(`${h.what} is live’s ${h.wide}, ${h.phone} on phones (${h.path})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(h.path);
    await expectSize(page, h.selector, h.wide);
    await page.setViewportSize({ width: 390, height: 844 });
    await expectSize(page, h.selector, h.phone);
  });
}

test('a content Section’s padding is live’s 110px from 1024px and 70px on phones', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/style-guide/');
  const band = page.locator('section.pt-17\\.5').first();
  expect(await band.evaluate((el) => getComputedStyle(el).paddingTop)).toBe('110px');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await band.evaluate((el) => getComputedStyle(el).paddingTop)).toBe('70px');
});

test('a Report tile is filled with live’s own Pillar colour under on-pillar-fill text', async ({ page }) => {
  await page.goto('/insights/reports/');
  const agile = page.locator('[data-component="report-card"]', { hasText: 'Agile Marketing' });
  await expect(agile).toHaveAttribute('data-accent', 'marketing');
  // Live's Rose, with live's darkest text, which passes AA on all four fills (ADR-0008).
  await expect(agile).toHaveCSS('background-color', 'rgb(255, 74, 125)');
  await expect(agile).toHaveCSS('color', 'rgb(20, 31, 38)');
});

test('every type size token in global.css is listed for cn, and no other', () => {
  const css = readFileSync('src/styles/global.css', 'utf8');
  expect([...themeTextSizes(css)].sort()).toEqual([...typeSizes].sort());
});

test('cn keeps a text colour beside a theme type size, and lets the size replace another', () => {
  expect(cn('text-inverse text-sm', 'text-quote')).toBe('text-inverse text-quote');
  expect(cn('text-size-inherit text-inherit')).toBe('text-size-inherit text-inherit');
  expect(cn('text-base', 'text-meta-phone lg:text-xl')).toBe('text-meta-phone lg:text-xl');
});

test('only attribute and state variants stay arbitrary; every other arbitrary value fails', () => {
  expect(ARBITRARY_ALLOWED.map((a) => a.why)).toEqual(['state variants on an attribute: data-[state=on]:, aria-[current=page]:']);
  const formerlyAllowed = ['text-[length:inherit]', 'transition-[width]', 'lg:grid-cols-[3fr_7fr]', 'aspect-[4/3]', 'basis-[85%]', 'max-h-[calc(100vh-5rem)]', 'lg:min-h-[min(56rem,100svh)]'];
  for (const cls of formerlyAllowed) {
    expect(findViolations('src/components/Card.astro', `<div class="flex ${cls}"></div>`).map((v) => v.rule), cls).toEqual(['arbitrary-value']);
  }
  const tokens =
    'text-size-inherit text-quote lg:text-quote text-copy-phone transition-width lg:grid-cols-cards-heading aspect-4/3 basis-slide-peek max-h-phone-menu lg:min-h-home-hero lg:w-split-photo data-[state=active]:bg-panel aria-[current=page]:bg-primary';
  expect(findViolations('src/components/Card.astro', `<div class="${tokens}"></div>`)).toEqual([]);
});
