import { expect, type Page } from '@playwright/test';

// Chrome animates the scroll that End, Home and Page Up/Down start. A test
// that moves focus while that animation runs gets dragged back to where the
// scroll was heading (#105). This waits until scrollY holds still between two
// checks 100ms apart.
export async function scrollSettled(page: Page) {
  let last = -1;
  await expect
    .poll(async () => {
      const y = await page.evaluate(() => scrollY);
      const still = y === last;
      last = y;
      return still;
    }, { intervals: [100], message: 'the page stops scrolling' })
    .toBe(true);
}
