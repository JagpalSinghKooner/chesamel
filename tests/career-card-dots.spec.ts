import { test, expect } from '@playwright/test';

// #151: live's faint dot pattern on a hovered job card, and on keyboard focus
// too (the request on #148). The dots fill the card inside its border, sit
// over the Indigo and under the content, and switch at once (no fade).

for (const width of [1440, 390]) {
  test(`Careers card at ${width}px: the dot pattern shows on hover and on keyboard focus, never at rest`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/');
    const cards = page.locator('[data-component="career-card"]');
    await expect(cards).toHaveCount(4);
    const card = cards.first();
    const dots = card.locator('[data-career-card-dots]');

    await expect(dots).toHaveAttribute('aria-hidden', 'true');
    await expect(dots).toBeHidden();
    await expect(dots).toHaveCSS('opacity', '0');
    await expect(dots).toHaveCSS('transition-duration', '0s');

    // Live's drawing: a 400 x 373 viewBox scaled to the card, 17 x 16 dots of
    // radius 1, 30 apart from (-40, -39), white at 15%.
    await expect(dots).toHaveAttribute('viewBox', '0 0 400 373');
    await expect(dots).toHaveCSS('color', 'rgba(255, 255, 255, 0.15)');
    await expect(dots).toHaveCSS('fill', 'rgba(255, 255, 255, 0.15)');
    const drawing = await dots.locator('path').evaluate((p: SVGPathElement) => {
      const b = p.getBBox();
      return { box: [b.x, b.y, b.width, b.height], dots: (p.getAttribute('d')!.match(/[mM]/g) ?? []).length, d: p.getAttribute('d')! };
    });
    expect(drawing.box).toEqual([-41, -40, 482, 452]);
    expect(drawing.dots).toBe(17 * 16);
    expect(drawing.d.match(/a1 1 0 1 0 2 0a1 1 0 1 0-2 0/g)).toHaveLength(17 * 16);

    await card.scrollIntoViewIfNeeded();
    await card.hover();
    await expect(dots).toBeVisible();
    await expect(dots).toHaveCSS('opacity', '1');
    // Inside the card.
    const box = (await card.boundingBox())!;
    const inner = (await dots.boundingBox())!;
    expect(inner.x).toBeGreaterThanOrEqual(box.x);
    expect(inner.y).toBeGreaterThanOrEqual(box.y);
    expect(inner.x + inner.width).toBeLessThanOrEqual(box.x + box.width);
    expect(inner.y + inner.height).toBeLessThanOrEqual(box.y + box.height);

    // Over the card's own fill, under its content, never taking the pointer.
    await expect(dots).toHaveCSS('pointer-events', 'none');
    await expect(dots).toHaveCSS('z-index', '-10');
    await expect(card).toHaveCSS('isolation', 'isolate');

    await page.mouse.move(1, 1);
    await expect(dots).toBeHidden();

    // Keyboard focus: Tab onto the card from the link before it.
    await card.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(card).toBeFocused();
    await expect(dots).toBeVisible();
    await expect(dots).toHaveCSS('opacity', '1');
  });
}
