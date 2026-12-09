// Contact hero's phone lines as live's (#1141, `text.mjs /contact/` and a
// probe of live's `a[href^="tel:"]`, 9 Dec 2026): the UK and QA lines put a
// plain "UK: " and "QA: " before a link holding only the number, while the
// KSA line links the whole "KSA: …" line, as live's.
import { test, expect } from '@playwright/test';

test("each phone line reads live's words and links live's part", async ({ page }) => {
  await page.goto('/contact/');
  const lines = await page
    .locator('[data-component="contact-details"] [data-contact-phone]')
    .evaluateAll((els) => els.map((el) => ({ text: el.textContent!.trim(), link: el.querySelector('a')!.textContent!.trim(), href: el.querySelector('a')!.getAttribute('href') })));
  expect(lines).toEqual([
    { text: 'UK: +44 203 371 8331', link: '+44 203 371 8331', href: 'tel:+442033718331' },
    { text: 'QA: +974 40078422', link: '+974 40078422', href: 'tel:+97440078422' },
    { text: 'KSA: +966 011 2432 694', link: 'KSA: +966 011 2432 694', href: 'tel:+9660112432694' },
  ]);
});
