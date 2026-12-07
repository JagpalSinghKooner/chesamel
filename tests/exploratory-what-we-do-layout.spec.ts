import { expect, test } from '@playwright/test';

// #667: What We Do's "Start with an Exploratory Assessment" as live's. Read on
// chesamel.com with `node scripts/measure-live/measure.mjs /what-we-do/` and
// `--widths=1024,1280,1920,768,640,600 /what-we-do/`, 7 Dec 2026:
//   - from 1024px the photo stops 3vw short of the centre line (481px at
//     1024px) and, from about 1408px on live (xl on ours, R4), 8vw short (605px
//     at 1440px, 806px at 1920px); the text starts on the centre line (x 512,
//     720, 960) and is 640px wide once the page column is 1280px;
//   - the "/ services & sub services" label sits 27px over the list;
//   - the list's items run on in a row, 60px apart, and wrap: two across at
//     390px and 1440px (the fourth alone on its own row at 390px), three at
//     768px; its items start 26px in.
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

const wide = [
  { width: 1024, photo: 481, x: 512 },
  { width: 1440, photo: 605, x: 720, text: 640 },
  { width: 1920, photo: 806, x: 960, text: 640 },
];

for (const { width, photo, x, text } of wide) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    test(`photo stops short of the centre line, where the text starts`, async ({ page }) => {
      const m = await read(page);
      expect(Math.abs(m.photo.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(m.photo.width - photo)).toBeLessThanOrEqual(2);
      expect(Math.abs(m.heading.x - x)).toBeLessThanOrEqual(1);
      if (text) expect(Math.abs(m.list.width - text)).toBeLessThanOrEqual(2);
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
    test(`the label sits 27px over a list that wraps ${perRow.join(', ')} to a row`, async ({ page }) => {
      const m = await read(page);
      expect(m.list.y - m.label.bottom).toBeCloseTo(27, 0);
      // Items 26px in from the list's start, 60px apart in a row.
      expect(m.items[0].x - m.list.x).toBeCloseTo(26, 0);
      const counts: number[] = [];
      m.items.forEach((item, i) => {
        if (i > 0 && Math.abs(item.y - m.items[i - 1].y) < 1) {
          counts[counts.length - 1]++;
          const prev = m.items[i - 1];
          expect(item.x - (prev.x + prev.width)).toBeCloseTo(60, 0);
        } else {
          counts.push(1);
          expect(item.x).toBeCloseTo(m.items[0].x, 0);
        }
      });
      expect(counts).toEqual(perRow);
    });
  });
}
