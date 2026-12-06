import { expect, test } from '@playwright/test';

// A Case Study's body paragraphs sit 25px apart and its list items 28px
// apart, as live's (#526). Live's values, from `node
// scripts/measure-live/measure.mjs /case-studies/the-founders-story-for-google-cloud/`
// on 6 Dec 2026, at 1440px and 390px: p mt 25px mb 25px, the list after "We
// needed to:" starting 25px under it, li mb 28px and the last li mb 0px.
for (const width of [1440, 390]) {
  test(`a Case Study's body paragraphs sit 25px apart and list items 28px apart at ${width}px (#526)`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/case-studies/the-founders-story-for-google-cloud/');
    // Read every box in one frame.
    const m = await page.locator('[data-case-study-body]').evaluate((body) => {
      const ps = [...body.children].filter((el) => el.tagName === 'P');
      const first = ps.find((p) => p.textContent!.startsWith('In 2024'))!;
      const needed = ps.find((p) => p.textContent!.trim() === 'We needed to:')!;
      const list = needed.nextElementSibling!;
      const items = [...list.querySelectorAll(':scope > li')].map((li) => li.getBoundingClientRect());
      return {
        paragraphs: first.nextElementSibling!.getBoundingClientRect().top - first.getBoundingClientRect().bottom,
        listTag: list.tagName,
        toList: items[0].top - needed.getBoundingClientRect().bottom,
        items: items.slice(1).map((box, i) => box.top - items[i].bottom),
      };
    });
    expect(Math.round(m.paragraphs)).toBe(25);
    expect(m.listTag).toBe('UL');
    expect(Math.round(m.toList)).toBe(25);
    expect(m.items.length).toBe(3);
    for (const gap of m.items) expect(Math.round(gap)).toBe(28);
  });
}
