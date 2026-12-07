import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ARBITRARY_ALLOWED, findViolations, themeTextSizes } from '../scripts/check-toolkit';
import { cn } from '../src/lib/utils';

// Theme parity (#65, #85, ADR-0008): live's Pillar fills, through Tailwind's
// classes or named theme tokens, never an arbitrary value.

test('a Report tile is filled with live’s own Pillar colour under on-pillar-fill text', async ({ page }) => {
  await page.goto('/insights/reports/');
  const agile = page.locator('[data-component="report-card"]', { hasText: 'Agile Marketing' });
  await expect(agile).toHaveAttribute('data-accent', 'marketing');
  // Live's Rose, with live's darkest text, which passes AA on all four fills (ADR-0008).
  await expect(agile).toHaveCSS('background-color', 'rgb(255, 74, 125)');
  await expect(agile).toHaveCSS('color', 'rgb(20, 31, 38)');
});

// ADR-0015 (#752): type sizes are Tailwind's own steps, so global.css names
// none, and no custom type style is left.
test('global.css names no type size token and no type-* style', () => {
  const css = readFileSync('src/styles/global.css', 'utf8');
  expect([...themeTextSizes(css)]).toEqual([]);
  expect(css).not.toMatch(/@utility\s+type-/);
});

test('cn keeps a text colour beside a type size, and lets the size replace another', () => {
  expect(cn('text-inverse text-sm', 'text-5xl')).toBe('text-inverse text-5xl');
  expect(cn('text-sm text-inherit')).toBe('text-sm text-inherit');
  expect(cn('text-base', 'text-lg lg:text-xl')).toBe('text-lg lg:text-xl');
  expect(cn('text-3xl text-heading', 'text-2xl text-inverse lg:text-3xl')).toBe('text-2xl text-inverse lg:text-3xl');
});

test('only attribute and state variants stay arbitrary; every other arbitrary value fails', () => {
  expect(ARBITRARY_ALLOWED.map((a) => a.why)).toEqual(['state variants on an attribute: data-[state=on]:, aria-[current=page]:']);
  const formerlyAllowed = ['text-[length:inherit]', 'transition-[width]', 'lg:grid-cols-[3fr_7fr]', 'aspect-[4/3]', 'basis-[85%]', 'max-h-[calc(100vh-5rem)]', 'lg:min-h-[min(56rem,100svh)]'];
  for (const cls of formerlyAllowed) {
    expect(findViolations('src/components/Card.astro', `<div class="flex ${cls}"></div>`).map((v) => v.rule), cls).toEqual(['arbitrary-value']);
  }
  const tokens =
    'text-sm text-5xl lg:text-7xl transition-width lg:grid-cols-cards-heading aspect-4/3 basis-slide-peek max-h-phone-menu lg:min-h-home-hero lg:w-split-photo data-[state=active]:bg-panel aria-[current=page]:bg-primary';
  expect(findViolations('src/components/Card.astro', `<div class="${tokens}"></div>`)).toEqual([]);
});
