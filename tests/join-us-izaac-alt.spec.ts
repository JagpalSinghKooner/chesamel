import { test, expect } from '@playwright/test';

// Ticket 743 (follow-up from #567, part of #72): Izaac Nicholas Chong's photo
// in the "+ Join us" strip carries live's alt text, "Izaac Chong"
// (`node scripts/measure-live/text.mjs /who-we-are/` printed
// `IMG …/2024/11/Izaac-Chong.png alt="Izaac Chong"`; curl of /who-we-are/ and
// /who-we-are/network/ on 7 Dec 2026 gave the same). The strip reads each
// photo's alt from the team member's content file, and the marquee's second
// copy stays hidden with an empty alt.

for (const path of ['/who-we-are/', '/who-we-are/network/']) {
  test(`${path} Join us photo of Izaac has live's alt text`, async ({ page }) => {
    await page.goto(path);
    const strip = page.locator('[data-component="section-join-us"]');
    // Izaac-Chong.png, resized to a WebP by Astro's image pipeline (#220).
    const izaac = 'img[src^="/_astro/Izaac-Chong."][src$=".webp"]';
    const photos = strip.locator(izaac);
    await expect(photos.first()).toHaveAttribute('alt', 'Izaac Chong');
    await expect(strip.locator('img[alt="Izaac Nicholas Chong"]')).toHaveCount(0);
    await expect(strip.locator(`[aria-hidden="true"] ${izaac}`)).toHaveAttribute('alt', '');
  });
}
