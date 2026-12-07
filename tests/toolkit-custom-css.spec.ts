import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { KEPT_CSS, KEPT_KEYFRAMES, KEPT_STYLE_BLOCKS, checkRepo, customStyleViolations, unusedRoles } from '../scripts/check-toolkit';

// #756 (ADR-0015 decision 8): Tailwind's own classes only. `npm run
// check:toolkit` refuses a new custom class, @utility, CSS rule or <style>
// block; what Tailwind can't express is on a named list, each with its reason.

const rules = (path: string, text: string) => customStyleViolations(path, text).map((v) => `${v.line}:${v.rule}`);

test('a new custom class, CSS rule or @utility in a stylesheet is refused', () => {
  expect(rules('src/styles/global.css', '.card-title {\n  color: var(--heading);\n}')).toEqual(['1:custom-css']);
  expect(rules('src/styles/global.css', '@layer components {\n  .btn { padding: 0; }\n}')).toEqual(['2:custom-css']);
  expect(rules('src/styles/global.css', '@media (width >= 64rem) {\n  main p { margin: 0; }\n}')).toEqual(['2:custom-css']);
  expect(rules('src/styles/global.css', '@utility mask-fade-x {\n  mask-image: none;\n}')).toEqual(['1:custom-css']);
  expect(rules('src/styles/global.css', '@custom-variant hocus (&:hover, &:focus);\n@custom-variant pointer {\n  @slot;\n}')).toEqual(['1:custom-css', '2:custom-css']);
  expect(rules('src/styles/theme.css', '.brand { --page: white; }')).toEqual(['1:custom-css']);
  // A kept selector belongs to its own file only.
  expect(rules('src/styles/theme.css', '[data-search-panel] { --pf-text: red; }')).toEqual(['1:custom-css']);
});

test('a @keyframes not on the list is refused, in @theme too', () => {
  expect(rules('src/styles/global.css', '@theme {\n  --animate-wobble: wobble 1s;\n  @keyframes wobble {\n    from { rotate: 0deg; }\n    to { rotate: 3deg; }\n  }\n}')).toEqual(['3:custom-css']);
  expect(rules('src/styles/global.css', '@theme {\n  @keyframes word-in {\n    from { translate: 0 110%; }\n  }\n}')).toEqual([]);
});

test('the kept rules, Tailwind at-rules and comments pass', () => {
  const css = [
    '@import "tailwindcss";',
    '@plugin "@tailwindcss/typography";',
    '/* .not-a-rule { color: red; } */',
    '@theme static {',
    '  --ease-card: ease;',
    '}',
    ':root {',
    '  --radius: 0;',
    '}',
    '@layer base {',
    '  * {',
    '    @apply border-border;',
    '  }',
    '}',
    '@media screen {',
    '  html.motion main > :not(:first-child) {',
    '    transition: opacity 0.7s ease-out;',
    '  }',
    '}',
  ].join('\n');
  expect(rules('src/styles/global.css', css)).toEqual([]);
  expect(rules('src/styles/theme.css', '[data-palette="live"] {\n  --page: white;\n}\n[data-accent="digital"] {\n  --pillar: var(--accent-digital);\n}')).toEqual([]);
});

test('a <style> block in a Component, layout or page is refused, except the listed ones', () => {
  expect(rules('src/components/molecules/Card.astro', '<div class="p-4"></div>\n<style>\n  .card { gap: 1rem; }\n</style>')).toEqual(['2:custom-css']);
  expect(rules('src/layouts/Base.astro', '<style is:global>\n  body { margin: 0; }\n</style>')).toEqual(['1:custom-css']);
  expect(rules('src/pages/about.astro', '<noscript><style>a { color: red; }</style></noscript>')).toEqual(['1:custom-css']);
  expect(rules('src/components/organisms/sections/TabsSection.astro', '<noscript>\n  <style is:global>\n    a { display: none; }\n  </style>\n</noscript>')).toEqual([]);
  // The Fulldev copies stay as delivered (ADR-0005).
  expect(rules('src/components/ui/carousel/carousel.astro', '<style>\n  .x { gap: 0; }\n</style>')).toEqual([]);
});

test('every kept piece has a name and a reason, and is marked where it lives', () => {
  for (const k of [...KEPT_CSS, ...KEPT_KEYFRAMES, ...KEPT_STYLE_BLOCKS]) {
    expect(k.name, JSON.stringify(k)).toMatch(/^[a-z-]+$/);
    expect(k.why.length, k.name).toBeGreaterThan(20);
  }
  for (const k of [...KEPT_CSS.filter((k) => k.file !== 'src/styles/theme.css'), ...KEPT_STYLE_BLOCKS]) {
    expect(readFileSync(k.file, 'utf8'), k.name).toContain(`kept: ${k.name}`);
  }
  const global = readFileSync('src/styles/global.css', 'utf8');
  for (const k of KEPT_KEYFRAMES) expect(global, k.name).toMatch(new RegExp(`@keyframes ${k.name}\\b`));
});

test('a theme role nothing uses is refused; one reached through another variable is in use', () => {
  const theme = [
    '[data-palette="live"] {',
    '  --page: white;',
    '  --heading: black;',
    '  --accent-digital: blue;',
    '  --unused: red;',
    '}',
    '[data-accent="digital"] {',
    '  --pillar: var(--accent-digital);',
    '}',
    '[data-palette] {',
    '  --background: var(--page);',
    '}',
    '@theme inline reference {',
    '  --color-page: var(--page);',
    '  --color-heading: var(--heading);',
    '  --color-accent-digital: var(--accent-digital);',
    '  --color-unused: var(--unused);',
    '  --color-pillar: var(--pillar);',
    '  --color-card: var(--page);',
    '}',
  ].join('\n');
  // --page through Fulldev's --background, --accent-digital through a Pillar's
  // accent; Fulldev's own names (card) are never reported.
  expect(unusedRoles(theme, ['<h2 class="hover:text-heading">', '<p class="text-pillar">', 'color: var(--background);'])).toEqual(['unused']);
  expect(unusedRoles(theme, ['<p class="bg-unused/10 marker:text-pillar">', 'var(--page) var(--heading)'])).toEqual([]);
});

test('the site keeps no custom CSS and no unused role', async () => {
  const found = (await checkRepo()).filter((v) => v.rule === 'custom-css' || v.rule === 'unused-role');
  expect(found).toEqual([]);
});
