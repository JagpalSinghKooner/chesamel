import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { COMMON_RATIOS, STANDARD_STEPS, findViolations } from '../scripts/check-toolkit';

// #754 (ADR-0015): sizes are Tailwind's own standard steps. `npm run
// check:toolkit` refuses a custom size token in a stylesheet, an in-between
// or off-scale step, a custom width or column track, an uncommon aspect
// ratio and a size in a style attribute.

const rules = (path: string, text: string) => findViolations(path, text).map((v) => `${v.line}:${v.rule}`);

test('a custom size token in a stylesheet is refused', () => {
  const tokens = [
    '--text-quote: 2.625rem;',
    '--text-quote--line-height: 1.1;',
    '--spacing: 0.3rem;',
    '--spacing-header: 6.5rem;',
    '--container-split-photo: 44.03%;',
    '--container-7xl: 83rem;',
    '--grid-template-columns-intro: 4fr 6fr;',
    '--aspect-office: 11 / 5;',
    '--breakpoint-xxl: 100rem;',
    '--radius-card: 2px;',
  ];
  for (const token of tokens) {
    expect(rules('src/styles/global.css', `@theme static {\n  ${token}\n}`), token).toEqual(['2:size-token']);
    expect(rules('src/styles/theme.css', `@theme {\n  ${token}\n}`), token).toEqual(['2:size-token']);
  }
});

test('Tailwind’s own radius names, the kit’s --radius, motion tokens and uses of a size are allowed', () => {
  const css = [
    ':root {',
    '  --radius: 0;',
    '}',
    '@theme inline {',
    '  --radius-sm: calc(var(--radius) * 0.6);',
    '  --radius-4xl: calc(var(--radius) * 2.6);',
    '}',
    '@theme static {',
    '  --ease-card: ease;',
    '  --transition-property-width: width;',
    '}',
    '.blog-body h2 { font-size: var(--text-3xl); }',
    '/* --container-old: 1px; in a comment */',
  ].join('\n');
  expect(rules('src/styles/global.css', css)).toEqual([]);
});

test('global.css names no size token of any kind', () => {
  expect(rules('src/styles/global.css', readFileSync('src/styles/global.css', 'utf8')).filter((r) => r.endsWith('size-token'))).toEqual([]);
});

test('an in-between or off-scale spacing or sizing step is refused', () => {
  const bad = ['pt-17.5', 'p-13', 'lg:mt-15', '-ms-18', 'gap-x-4.5', 'w-13', 'size-175', 'min-h-136', 'max-h-400', 'top-30', 'xl:end-115', 'translate-y-2.25', 'basis-27/100', 'w-3/7'];
  for (const cls of bad) {
    expect(rules('src/components/Card.astro', `<div class="flex ${cls}"></div>`), cls).toEqual(['1:size-step']);
  }
});

test('a custom width or column track by name is refused', () => {
  const bad = ['lg:w-split-photo', 'basis-slide-peek', 'md:basis-heading-row-title', 'lg:max-w-insight-text', 'max-h-phone-menu', 'lg:grid-cols-approach', 'lg:grid-cols-cards-heading', 'grid-cols-13', 'col-span-14'];
  for (const cls of bad) {
    expect(rules('src/pages/index.astro', `<div class="grid ${cls}"></div>`), cls).toEqual(['1:size-step']);
  }
});

test('every standard step, fraction, named container and column track is allowed', () => {
  const steps = STANDARD_STEPS.flatMap((s) => [`p-${s}`, `-mt-${s}`, `w-${s}`, `gap-x-${s}`]).join(' ');
  expect(rules('src/components/Card.astro', `<div class="${steps}"></div>`)).toEqual([]);
  const good =
    'w-1/2 basis-5/12 start-1/12 top-1/6 w-7/5 lg:translate-y-3/5 w-md max-w-7xl max-w-prose lg:w-2xl h-dvh min-h-svh max-h-screen size-full w-auto inset-x-0 mx-auto grid-cols-1 lg:grid-cols-12 col-span-7 lg:col-start-9 row-start-1 col-span-full auto-cols-fr *:-ms-12 space-x-reverse';
  expect(rules('src/components/Card.astro', `<div class="${good}"></div>`)).toEqual([]);
});

test('an aspect ratio outside the common ones is refused', () => {
  for (const cls of ['aspect-11/5', 'aspect-185/207', 'md:aspect-80/37']) {
    expect(rules('src/components/Card.astro', `<div class="${cls}"></div>`), cls).toEqual(['1:aspect-ratio']);
  }
  const good = ['aspect-square', 'aspect-video', 'md:aspect-auto', ...COMMON_RATIOS.map((r) => `aspect-${r}`)].join(' ');
  expect(rules('src/components/Card.astro', `<div class="${good}"></div>`)).toEqual([]);
});

test('a size in a style attribute is refused; other styles and run-time sizes are not', () => {
  const bad = ['style="width: 40px"', "style='padding-top: 1rem; color: var(--heading)'", 'style={{ marginTop: 8 }}', 'style={`height: ${h}px`}', 'style="z-index: 2; max-width: 30rem"', 'style="font-size: 2rem"'];
  for (const attribute of bad) {
    expect(rules('src/components/Card.astro', `<div ${attribute}></div>`), attribute).toEqual(['1:inline-style-size']);
  }
  expect(rules('src/components/Card.astro', '<div style="z-index: calc(var(--stack, 0) * 2 + 101)"></div>')).toEqual([]);
  expect(rules('src/components/Card.astro', "  el.style.width = `${w}px`;")).toEqual([]);
});

test('sizes in comments and prose are not classes', () => {
  expect(rules('src/components/Card.astro', '// live’s pt-17.5 and w-13, measured')).toEqual([]);
  expect(rules('src/components/Card.astro', '{/* live’s 44.03% as w-split-photo */}')).toEqual([]);
  expect(rules('src/components/Card.astro', '<p>An end-to-end, top-down offer.</p>')).toEqual([]);
});

test('the Fulldev copies keep their own sizes', () => {
  expect(rules('src/components/ui/card/card.astro', '<div class="p-13 aspect-11/5 lg:grid-cols-approach" style="width: 40px"></div>')).toEqual([]);
});
