import { expect, test } from '@playwright/test';

// #667: What We Do's "Start with an Exploratory Assessment" as live's. Read on
// chesamel.com with `node scripts/measure-live/measure.mjs /what-we-do/` and
// `--widths=1024,1280,1920,768,640,600 /what-we-do/`, 7 Dec 2026:
//   - from 1024px the photo sits at the window's left edge and stops short of
//     the text, beside it;
//   - the "/ services & sub services" label sits over the list;
//   - the list's items run on in a row and wrap: two across at 390px and
//     1440px (the fourth alone on its own row at 390px), three at 768px.
// Sizes and gaps follow Tailwind's steps (ADR-0015), so aren't checked.
const heading = 'Start with an Exploratory Assessment';

type Box = { x: number; y: number; width: number; bottom: number };

async function read(page: import('@playwright/test').Page) {
  await page.goto('/what-we-do/');
  return page.evaluate((name) => {
    const box = (el: Element): Box => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y + window.scrollY, width: r.width, bottom: r.bottom + window.scrollY };
    };
    const h = [...document.querySelectorAll('h2')].find((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim() === name)!;
    const section = h.closest('section')!;
    const list = section.querySelector('ul')!;
    return {
      heading: box(h),
      photo: box(section.querySelector('img')!),
      label: box(list.previousElementSibling!),
      list: box(list),
      items: [...list.querySelectorAll('li')].map(box),
    };
  }, heading);
}

for (const width of [1024, 1440, 1920]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    test(`photo sits at the left edge and stops short of the text`, async ({ page }) => {
      const m = await read(page);
      expect(Math.abs(m.photo.x)).toBeLessThanOrEqual(1);
      expect(m.photo.x + m.photo.width).toBeLessThan(m.heading.x);
    });
  });
}

const rows = [
  { width: 390, perRow: [2, 1, 1] },
  { width: 768, perRow: [3, 1] },
  { width: 1440, perRow: [2, 2] },
];

for (const { width, perRow } of rows) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    test(`the label sits over a list that wraps ${perRow.join(', ')} to a row`, async ({ page }) => {
      const m = await read(page);
      expect(m.list.y).toBeGreaterThanOrEqual(m.label.bottom - 1);
      const counts: number[] = [];
      m.items.forEach((item, i) => {
        if (i > 0 && Math.abs(item.y - m.items[i - 1].y) < 1) {
          counts[counts.length - 1]++;
          const prev = m.items[i - 1];
          expect(item.x).toBeGreaterThan(prev.x + prev.width);
        } else {
          counts.push(1);
          expect(Math.abs(item.x - m.items[0].x)).toBeLessThanOrEqual(1);
        }
      });
      expect(counts).toEqual(perRow);
    });
  });
}
