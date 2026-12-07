// Ticket 815: Contact's "Our Other Locations" slider controls copy live's,
// measured on /contact/ (`colours.mjs`, `motion.mjs`, `shots.mjs`): grey boxes
// rgba(217,219,222,0.1) with no border, 0.2 hovered over 0.3s ease with the
// off-white arrow unchanged, a grey
// track rgba(181,186,191,0.6) with an Indigo bar before them, the two boxes side
// by side, and no counter. Colours, interactions and structure only: sizes
// follow ADR-0015.
import { expect, test, type Page } from '@playwright/test';

const slider = (page: Page) => page.getByRole('group', { name: 'Our Other Locations' }).and(page.locator('[data-slider]'));

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/contact/');
  const s = slider(page);
  await s.scrollIntoViewIfNeeded();
  await expect(s).toHaveAttribute('data-ready', '');
  return s;
}

for (const width of [1440, 390]) {
  test(`at ${width}px: live’s grey boxes after a grey track with an Indigo bar, and no counter`, async ({ page }) => {
    const s = await open(page, width);
    const controls = s.locator('[data-controls]');
    await expect(controls).toBeVisible();
    await expect(controls).toHaveAttribute('data-look', 'box');
    await expect(s.locator('[data-slide-count]')).toHaveCount(0);

    const prev = s.getByRole('button', { name: 'Previous' });
    const next = s.getByRole('button', { name: 'Next' });
    for (const button of [prev, next]) {
      await expect(button).toHaveCSS('border-top-width', '0px');
      await expect(button).toHaveCSS('background-color', 'rgba(217, 219, 222, 0.1)');
      await expect(button).toHaveCSS('color', 'rgb(245, 245, 245)');
      await expect(button).toHaveCSS('transition-duration', '0.3s');
      await expect(button).toHaveCSS('transition-timing-function', 'ease');
    }
    // At the start Previous is disabled but looks the same, as live's.
    await expect(prev).toBeDisabled();
    await expect(prev).toHaveCSS('opacity', '1');

    const progress = s.locator('[data-progress]');
    await expect(progress.locator('..')).toHaveCSS('background-color', 'rgba(181, 186, 191, 0.6)');
    await expect(progress).toHaveCSS('background-color', 'rgb(115, 66, 255)');

    // The track comes first, then Previous and Next side by side, on one row.
    const [track, p, n] = await page.evaluate(() => {
      const group = [...document.querySelectorAll('[data-slider]')].find((e) => e.closest('[data-component="office-list"]'))!;
      const box = (e: Element | null) => e!.getBoundingClientRect();
      const b = [box(group.querySelector('[data-progress]')!.parentElement), box(group.querySelector('[data-carousel-previous]')), box(group.querySelector('[data-carousel-next]'))];
      return b.map((r) => ({ left: r.left, right: r.right, mid: r.top + r.height / 2 }));
    });
    expect(track.right).toBeLessThanOrEqual(p.left);
    expect(p.right).toBeLessThanOrEqual(n.left);
    expect(Math.abs(p.mid - n.mid)).toBeLessThan(2);
    expect(Math.abs(track.mid - p.mid)).toBeLessThan(2);

    // Hovered, only the box turns a shade lighter: the arrow stays off-white.
    await next.hover();
    await expect(next).toHaveCSS('background-color', 'rgba(217, 219, 222, 0.2)');
    await expect(next).toHaveCSS('color', 'rgb(245, 245, 245)');
  });
}

test('the Indigo bar grows as the row moves on', async ({ page }) => {
  const s = await open(page, 390);
  const progress = s.locator('[data-progress]');
  const share = () => progress.evaluate((e) => e.getBoundingClientRect().width / e.parentElement!.getBoundingClientRect().width);
  const before = await share();
  await s.getByRole('button', { name: 'Next' }).click();
  await expect.poll(share).toBeGreaterThan(before);
});
