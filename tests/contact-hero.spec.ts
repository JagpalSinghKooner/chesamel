// Contact's hero as live's (#1070, with #1071 and #1072 merged in, all from
// #904's `measure.mjs` and `text.mjs` /contact/). The subtitle is live's grey
// body text, the details' colour, not Indigo (an Industry's light hero too);
// it reads live's curly "We’d"; and below md (768px) each contact icon sits
// centred above its text, beside it from md.
import { test, expect, type Page } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

const subtitle = (page: Page) => page.locator('[data-component="page-hero"] [data-hero-subtitle]');

test('the subtitle reads live\'s words', async ({ page }) => {
  await page.goto('/contact/');
  await expect(subtitle(page)).toHaveText('Curious about working with us? We’d love to chat.');
});

// Live's subtitle and its email and phones share one grey (127,132,140),
// our AA `body` role (register: body text). Neither is Indigo.
for (const path of ['/contact/', '/industries/finance/']) {
  test(`the light hero's subtitle is the body grey, not Indigo, on ${path}`, async ({ page }) => {
    await page.goto(path);
    const { color, body, emphasis } = await subtitle(page).evaluate((el) => {
      const probe = (cls: string) => {
        const p = document.createElement('span');
        p.className = cls;
        el.parentElement!.append(p);
        const c = getComputedStyle(p).color;
        p.remove();
        return c;
      };
      return { color: getComputedStyle(el).color, body: probe('text-body'), emphasis: probe('text-emphasis') };
    });
    expect(color).toBe(body);
    expect(color).not.toBe(emphasis);
  });
}

// Each detail: its icon and its text (the email, or the phone numbers),
// read in one frame.
const details = (page: Page) =>
  page.locator('[data-component="contact-details"] [data-contact-detail]').evaluateAll((items) =>
    items.map((item) => {
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      };
      return { icon: box(item.querySelector('[data-icon]')!), text: box(item.querySelector('[data-contact-text]')!) };
    }),
  );

for (const width of [390, 767]) {
  test(`each contact icon sits centred above its text at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/contact/');
    const items = await details(page);
    expect(items).toHaveLength(2);
    for (const { icon, text } of items) {
      expect(icon.bottom).toBeLessThanOrEqual(text.top);
      expect(Math.abs((icon.left + icon.right) / 2 - (text.left + text.right) / 2)).toBeLessThan(2);
    }
    // The email above the phones, as live's.
    expect(items[0].text.bottom).toBeLessThanOrEqual(items[1].icon.top);
  });
}

for (const width of [768, 1440]) {
  test(`each contact icon sits beside its text at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/contact/');
    const items = await details(page);
    for (const { icon, text } of items) {
      expect(icon.right).toBeLessThanOrEqual(text.left);
      expect(icon.top).toBeLessThan(text.bottom);
    }
    // The email and the phones beside each other, as live's.
    expect(items[0].text.right).toBeLessThanOrEqual(items[1].icon.left);
  });
}
