import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// #68: Who We Are's Our Approach cards show live's drawings, copied from
// live's inline SVG into public/images/approach/ (several colours, so images,
// ADR-0005). Each is 125px at every width, decorative, over the text on
// phones and beside it from 600px (sm). Live's heading starts 16px below
// the drawing's top (its h4's top margin); the gap is 7.8px on phones, 24px
// from lg. Measured on live with scripts/measure-live/measure.mjs, 2 Dec 2026.

const steps = [
  ['Planning', 'planning'],
  ['Teamwork', 'teamwork'],
  ['Collaboration', 'collaboration'],
  ['Opportunity', 'opportunity'],
  ['Business goal', 'business-goal'],
] as const;

// Live's colours in the drawings: Indigo, its lilac tint and the lime accent.
const liveColours = ['#7342FF', '#DBCFFF', '#C2F00F'];

test('each Our Approach drawing is live\'s 125 x 125 SVG in live\'s colours', () => {
  for (const [, slug] of steps) {
    const svg = readFileSync(`public/images/approach/${slug}.svg`, 'utf8');
    expect(svg, slug).toMatch(/^<svg width="125" height="125" viewBox="0 0 125 125" fill="none" xmlns="http:\/\/www\.w3\.org\/2000\/svg">/);
    expect(svg, slug).not.toMatch(/currentColor|var\(/);
    const colours = new Set(svg.match(/#[0-9A-F]{6}/gi));
    for (const c of colours) expect([...liveColours], `${slug} uses ${c}`).toContain(c.toUpperCase());
    expect(colours.size, slug).toBeGreaterThan(1);
  }
});

for (const width of [1440, 390]) {
  test(`Who We Are at ${width}px: every Our Approach card shows live's drawing, at live's size and place`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/who-we-are/');
    const section = page.locator('[data-component="section-cards"]', { hasText: 'Our Approach' });
    const cards = section.locator('article');
    await expect(cards).toHaveCount(steps.length);

    for (const [i, [heading, slug]] of steps.entries()) {
      const card = cards.nth(i);
      await expect(card.getByRole('heading')).toHaveText(heading);
      const img = card.locator('img[data-card-illustration]');
      await expect(img).toHaveAttribute('src', `/images/approach/${slug}.svg`);
      await expect(img).toHaveAttribute('alt', '');
      await expect(img).toHaveAttribute('aria-hidden', 'true');
      await expect(img).toHaveCSS('width', '125px');
      await expect(img).toHaveCSS('height', '125px');
    }

    const card = cards.first();
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator('img')).toHaveJSProperty('complete', true);
    expect(await card.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(125);
    // Read in one frame: the card may still be moving into place as it reveals.
    const { art, img, title } = await card.evaluate((a) => {
      const box = (e: Element) => {
        const r = e.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      return { art: box(a), img: box(a.querySelector('img')!), title: box(a.querySelector('h1,h2,h3,h4,h5,h6')!) };
    });
    expect(img.x).toBeCloseTo(art.x, 0);
    expect(img.y).toBeCloseTo(art.y, 0);
    if (width === 1440) {
      // Beside the text, 24px apart; the heading 16px below the drawing's top.
      expect(title.x - (img.x + img.width)).toBeCloseTo(24, 0);
      expect(title.y - img.y).toBeCloseTo(16, 0);
    } else {
      // Over the text, 7.8px apart, then the heading's 16px.
      expect(title.x).toBeCloseTo(img.x, 0);
      expect(title.y - (img.y + img.height)).toBeCloseTo(23.8, 0);
    }
  });
}

test('the style guide shows the Cards in a Slider sample with live\'s drawings', async ({ page }) => {
  await page.goto('/style-guide/');
  const sample = page.locator('[data-component="section-cards"]', { hasText: 'Cards in a Slider' });
  await expect(sample.locator('img[data-card-illustration]')).toHaveCount(steps.length);
});
