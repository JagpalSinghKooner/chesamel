import { test, expect } from '@playwright/test';

// #274: Who We Are's Our Approach cards follow live's layout: the first card
// under the heading, each title over its text, and the slides to the view
// (checked on live with `node scripts/measure-live/measure.mjs /who-we-are/`,
// 4 Dec 2026): two slides at 1440px, one at a time at 390px, one and a half
// at 768px. Sizes and spacing follow Tailwind's standard steps (ADR-0015), so
// only the layout is checked here.

const widths = [
  { width: 1440, perView: 2 },
  { width: 390, perView: 1 },
] as const;

for (const m of widths) {
  test(`Who We Are at ${m.width}px: Our Approach cards take live's layout, ${m.perView} to the view`, async ({ page }) => {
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
      const heading = s.querySelector('h2')!;
      const container = s.querySelector('[data-slider]')!.getBoundingClientRect();
      const slides = [...s.querySelectorAll('[data-slide]')].map((slide) => {
        const art = slide.querySelector('article')!;
        return { x: box(art).x, right: box(art).right };
      });
      const art = s.querySelector('article')!;
      return {
        headingBottom: box(heading).bottom,
        imgTop: box(art.querySelector('img')!).top,
        titleBottom: box(art.querySelector('h3')!).bottom,
        textTop: box(art.querySelector('p')!).top,
        slides,
        column: { right: container.right },
      };
    });

    // The title sits over its text.
    expect(read.textTop).toBeGreaterThanOrEqual(read.titleBottom);
    // The first card's drawing starts under the heading.
    expect(read.imgTop).toBeGreaterThanOrEqual(read.headingBottom);
    // Slides side by side, never overlapping, as many to the view as live's.
    const [first, second, third] = read.slides;
    expect(second.x).toBeGreaterThanOrEqual(first.right);
    const lastInView = m.perView === 2 ? second : first;
    const firstOut = m.perView === 2 ? third : second;
    expect(lastInView.right).toBeLessThanOrEqual(read.column.right + 1);
    expect(firstOut.x).toBeGreaterThanOrEqual(read.column.right - 1);
  });
}

test('Who We Are at 768px: Our Approach shows one and a half slides, as live', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto('/who-we-are/');
  const section = page.locator('[data-component="section-cards"]', { hasText: 'Our Approach' });
  await section.scrollIntoViewIfNeeded();
  await expect(section.locator('[data-slider]')).toHaveAttribute('data-ready', '');
  const { column, slides } = await section.evaluate((s) => ({
    column: s.querySelector('[data-slider]')!.getBoundingClientRect().right,
    slides: [...s.querySelectorAll('[data-slide] article')].map((a) => a.getBoundingClientRect()),
  }));
  const [first, second] = slides;
  // The first slide whole, the second cut by the column's edge.
  expect(first.right).toBeLessThanOrEqual(column + 1);
  expect(second.x).toBeGreaterThanOrEqual(first.right);
  expect(second.x).toBeLessThan(column);
  expect(second.right).toBeGreaterThan(column);
});
