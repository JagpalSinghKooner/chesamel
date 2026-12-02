// Keyboard focus shows a revealing Section at once (#145, R2, WCAG 2.4.11).
// The scroll reveal (Base.astro, global.css) moves a Section up 2rem over
// 0.7s once an IntersectionObserver sees it. The header's focus fix measures
// the focused element one frame after focus, so a Section still rising after
// that carried the focused element under the header on a slow runner. Here
// every observer callback is held back 1000ms, as on a slow runner at worst,
// and each focused element is sampled over the following second.
import { test, expect } from '@playwright/test';
import { scrollSettled } from './scroll-settled';

test.describe('keyboard focus is never carried under the header by the scroll reveal', () => {
  test('tabbing backwards through What We Do at 390px, observers 1000ms late', async ({ page }) => {
    // Up to about 70 stops, each sampled for a second.
    test.setTimeout(180_000);
    await page.addInitScript(() => {
      const Native = window.IntersectionObserver;
      window.IntersectionObserver = class extends Native {
        constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          super((entries, observer) => setTimeout(() => callback(entries, observer), 1000), options);
        }
      };
    });
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/what-we-do/');
    // Jump to the end at once, as a slow runner's End scroll does when it
    // paints few frames: the Sections passed over are then never seen by the
    // observer, so each starts revealing only when focus brings it into view.
    // A smooth End scroll reveals them on the way down, hiding the race.
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await scrollSettled(page);
    await page.locator('footer').getByRole('link').last().focus();
    for (let i = 0; i < 120; i++) {
      await page.keyboard.press('Shift+Tab');
      const inHeader = await page.evaluate(() => document.querySelector('[data-header]')!.contains(document.activeElement) || document.activeElement === document.body);
      if (inHeader) break;
      // Ten samples over the next second, each the focused element's top less
      // the header's foot: none may be negative.
      const gaps = await page.evaluate(async () => {
        const samples: number[] = [];
        for (let s = 0; s < 10; s++) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          samples.push(Math.round((document.activeElement as HTMLElement).getBoundingClientRect().top - document.querySelector('[data-header]')!.getBoundingClientRect().bottom));
        }
        return samples;
      });
      expect(Math.min(...gaps), `focus ${i + 1} from the end, gaps ${gaps.join(', ')}`).toBeGreaterThanOrEqual(0);
    }
  });
});
