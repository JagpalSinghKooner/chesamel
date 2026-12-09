// The client-logo strip names each logo in its alt text (#1110). Live's logos
// all carry alt="" (text.mjs on / and /who-we-are/, 9 Dec 2026); the Project
// Manager chose to keep ours for accessibility. The strip lists its logos
// twice for the loop: only the first copy is named, the second is hidden from
// screen readers with empty alt text.
import { test, expect } from '@playwright/test';

const strips = [
  {
    path: '/',
    tone: 'light',
    // Live's order (#1121): text.mjs on / lists ancoris-colour.svg first,
    // then nepremacy-color.svg … customLogo.png.
    names: ['Ancoris', 'Nepremacy', 'Systango', 'Wilson James', 'Comgest', 'Google', 'eBay', 'Malomatia'],
  },
  { path: '/who-we-are/', tone: 'dark', names: ['Ancoris', 'Nepremacy', 'eBay', 'Wilson James', 'Google'] },
];

for (const { path, tone, names } of strips) {
  test(`${path}: the ${tone} logo strip names each logo once for screen readers`, async ({ page }) => {
    await page.goto(path);
    const strip = page.locator(`[data-component="client-logos"][data-tone="${tone}"]`).first();

    const shown = await strip.locator('img').evaluateAll((imgs) =>
      imgs.filter((img) => !img.closest('[aria-hidden="true"]')).map((img) => img.getAttribute('alt')),
    );
    expect(shown).toEqual(names);

    const hidden = await strip.locator('[aria-hidden="true"] img').evaluateAll((imgs) => imgs.map((img) => img.getAttribute('alt')));
    expect(hidden).toEqual(names.map(() => ''));
  });
}
