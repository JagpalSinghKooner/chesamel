import { test, expect } from '@playwright/test';

// The homepage's Latest Insights shortcuts as live's (#554): 16px apart, an
// rgb(181 186 191) border, All Insights about 28.8px after News, and hidden on
// phones (live hides them up to 768px; ours below Tailwind's md). Measured on
// live with `measure.mjs /` and `--widths=768,769`, 7 Dec 2026. Live's grey
// text, rgb(127 132 140), is 3.45:1 on the band at 20px and fails AA, so ours
// is the nearest grey that passes, rgb(108 113 120) (ADR-0006, ADR-0008 R2).

const names = ['Blog', 'Podcasts', 'Reports', 'Webinar', 'News'];

test('at 1440px the shortcuts are 16px apart in grey that passes AA, All Insights 28px after News', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const band = page.getByRole('region', { name: 'Latest Insights' });
  const links = [...names, 'All Insights'].map((name) => band.getByRole('link', { name, exact: name !== 'All Insights' }).first());
  const boxes = [];
  for (const link of links) boxes.push((await link.boundingBox())!);
  for (let i = 1; i < names.length; i += 1) {
    expect(Math.round(boxes[i].x - (boxes[i - 1].x + boxes[i - 1].width))).toBe(16);
  }
  const last = names.length - 1;
  expect(Math.round(boxes[last + 1].x - (boxes[last].x + boxes[last].width))).toBe(28);
  for (const link of links.slice(0, names.length)) {
    const [color, border] = await link.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).borderTopColor]);
    expect(color).toBe('rgb(108, 113, 120)');
    expect(border).toBe('rgb(181, 186, 191)');
  }
});

for (const width of [390, 767]) {
  test(`at ${width}px the shortcuts are hidden, All Insights stays`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    const band = page.getByRole('region', { name: 'Latest Insights' });
    for (const name of names) await expect(band.getByRole('link', { name, exact: true })).toBeHidden();
    await expect(band.getByRole('link', { name: /^All Insights/ })).toBeVisible();
  });
}
