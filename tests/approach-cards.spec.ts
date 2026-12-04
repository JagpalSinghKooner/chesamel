import { test, expect } from '@playwright/test';

// #274: Who We Are's Our Approach cards copy live's title and text sizes, the
// space between title and text, the slides' width and spacing, and where the
// first card starts under the heading. Measured on live with
// `node scripts/measure-live/measure.mjs /who-we-are/`, 4 Dec 2026:
//   1440px: title 30px/33px, text 20px/30px, title 16px over the text,
//           slides 595px wide and 685px apart (90px between), first card's
//           drawing 139px under the heading's bottom
//   390px:  title 24.44px/26.88px, text 14.44px/21.66px, the same 16px,
//           one slide at a time, 20px between, first drawing 78px under it.
//   768px and 1023px (`--widths=600,768,1023,1024`): one and a half slides,
//           60px between (441px wide at 768px, 594px at 1023px); 600px is
//           one slide 20px apart and 1024px two slides 90px apart. Between
//           390px and 1024px live's type and offset grow with the screen; ours
//           keep the phone values below lg, as answered on #85.
// Live's slides at 390px are 351px wide inside its 19.5px gutter; ours are
// 350px inside the 20px gutter approved on #85, so the width follows the
// column here rather than a fixed number.

const widths = [
  { width: 1440, title: 30, titleLine: 33, text: 20, textLine: 30, slide: 595, between: 90, offset: 139 },
  { width: 390, title: 24.4375, titleLine: 26.88, text: 14.4375, textLine: 21.66, slide: null, between: 20, offset: 78 },
] as const;

for (const m of widths) {
  test(`Who We Are at ${m.width}px: Our Approach cards take live's sizes, spacing and place`, async ({ page }) => {
    await page.setViewportSize({ width: m.width, height: 900 });
    await page.goto('/who-we-are/');
    const section = page.locator('[data-component="section-cards"]', { hasText: 'Our Approach' });
    const cards = section.locator('article');
    await expect(cards).toHaveCount(5);
    await section.scrollIntoViewIfNeeded();
    // Wait for the slider to start, so the row is placed as it will stay.
    await expect(section.locator('[data-slider]')).toHaveAttribute('data-ready', '');

    const read = await section.evaluate((s) => {
      const box = (e: Element) => e.getBoundingClientRect();
      const css = (e: Element) => getComputedStyle(e);
      const heading = s.querySelector('h2')!;
      const container = s.querySelector('[data-slider]')!.getBoundingClientRect();
      const slides = [...s.querySelectorAll('[data-slide]')].map((slide) => {
        const art = slide.querySelector('article')!;
        return { x: box(art).x, width: box(art).width };
      });
      const art = s.querySelector('article')!;
      const title = art.querySelector('h3')!;
      const text = art.querySelector('p')!;
      return {
        headingBottom: box(heading).bottom,
        imgTop: box(art.querySelector('img')!).top,
        title: { size: parseFloat(css(title).fontSize), line: parseFloat(css(title).lineHeight), bottom: box(title).bottom },
        text: { size: parseFloat(css(text).fontSize), line: parseFloat(css(text).lineHeight), top: box(text).top },
        slides,
        column: container.width,
      };
    });

    expect(read.title.size).toBeCloseTo(m.title, 1);
    expect(read.title.line).toBeCloseTo(m.titleLine, 0);
    expect(read.text.size).toBeCloseTo(m.text, 1);
    expect(read.text.line).toBeCloseTo(m.textLine, 0);
    // The title sits 16px over its text.
    expect(read.text.top - read.title.bottom).toBeCloseTo(16, 0);
    // The first card's drawing starts live's distance under the heading.
    expect(read.imgTop - read.headingBottom).toBeCloseTo(m.offset, 0);
    // Slides: live's width (two to the column at 1440px, the column at 390px) and the space between.
    const [first, second] = read.slides;
    expect(first.width).toBeCloseTo(m.slide ?? read.column, 0);
    expect(second.x - (first.x + first.width)).toBeCloseTo(m.between, 0);
  });
}

test('Who We Are at 768px: Our Approach shows one and a half slides, 60px apart, as live', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto('/who-we-are/');
  const section = page.locator('[data-component="section-cards"]', { hasText: 'Our Approach' });
  await section.scrollIntoViewIfNeeded();
  await expect(section.locator('[data-slider]')).toHaveAttribute('data-ready', '');
  const { column, slides } = await section.evaluate((s) => ({
    column: s.querySelector('[data-slider]')!.getBoundingClientRect().width,
    slides: [...s.querySelectorAll('[data-slide] article')].map((a) => a.getBoundingClientRect()),
  }));
  const [first, second] = slides;
  // Two thirds of the column plus one gap, less the gap: 1.5 slides to the view.
  expect(first.width).toBeCloseTo(((column + 60) * 2) / 3 - 60, 0);
  expect(second.x - (first.x + first.width)).toBeCloseTo(60, 0);
});
