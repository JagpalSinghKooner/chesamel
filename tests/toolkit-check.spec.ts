import { test, expect } from '@playwright/test';
import { checkRepo, findViolations, formatViolation, structureViolations } from '../scripts/check-toolkit';

const rules = (path: string, text: string) => findViolations(path, text).map((v) => `${v.line}:${v.rule}`);

test('an inline svg in a Component is caught, with its line', () => {
  expect(rules('src/components/Card.astro', '---\n---\n<div>\n  <svg viewBox="0 0 1 1"></svg>\n</div>')).toEqual(['4:inline-svg']);
});

test('Icon, BrandmarkRings and the Fulldev copies may draw their own svg', () => {
  for (const path of ['src/components/atoms/Icon.astro', 'src/components/atoms/BrandmarkRings.astro', 'src/components/ui/button/button.astro']) {
    expect(rules(path, '<svg viewBox="0 0 1 1"></svg>')).toEqual([]);
  }
});

test('a hex colour is caught, but entities and fragment links are not', () => {
  expect(rules('src/layouts/Base.astro', '<p style="color: #7342FF">x</p>\n<p class="bg-[#fff]">y</p>')).toEqual(['1:hex', '2:hex', '2:colour-class']);
  expect(rules('src/layouts/Base.astro', '<a href="#main">Skip</a> it&#8217;s <a href="#faded">x</a>')).toEqual([]);
});

test('@keyframes is caught outside Hero and BrandmarkRings', () => {
  const css = '<style>\n  @keyframes spin { to { transform: rotate(1turn); } }\n</style>';
  expect(rules('src/components/Spinner.astro', css)).toEqual(['2:keyframes']);
  expect(rules('src/components/organisms/Hero.astro', css)).toEqual([]);
  expect(rules('src/components/atoms/BrandmarkRings.astro', css)).toEqual([]);
});

test('arbitrary sizes, spacing and breakpoints are caught', () => {
  const bad = ['p-[13px]', 'size-[28rem]', 'xl:text-[5.25rem]', '-mt-[0.5em]', 'top-[-10px]', 'min-[1000px]:flex', 'max-[600px]:hidden'];
  for (const cls of bad) {
    expect(rules('src/components/Card.astro', `<div class="flex ${cls}"></div>`), cls).toEqual(['1:arbitrary-value']);
  }
});

test('tokens and the allowed arbitrary values are allowed', () => {
  // Since #65 (ADR-0008) only attribute and state variants stay arbitrary;
  // since #754 (ADR-0015) every size is Tailwind's own standard class.
  const good =
    'max-w-(--container-7xl) text-sm data-[state=active]:bg-panel group-data-[tone=light]/header:flex aria-[current=page]:bg-primary lg:grid-cols-10 lg:col-span-3 aspect-4/3 transition-width max-h-screen min-h-96 max-w-7xl';
  expect(rules('src/components/Card.astro', `<div class="${good}"></div>`)).toEqual([]);
  // TypeScript's indexing and array types are not classes.
  expect(rules('src/components/Card.astro', 'const a = steps[top][0]; let b: string[] = list[i];')).toEqual([]);
});

test('any other arbitrary value or variant is caught, in pages too (#44)', () => {
  const bad = ['lg:gap-[8%]', 'lg:max-w-[42%]', '[&::-webkit-details-marker]:hidden', '[mask-image:none]', 'basis-[60%]', 'w-[calc(100%-2rem)]'];
  for (const cls of bad) {
    expect(rules('src/pages/index.astro', `<div class="flex ${cls}"></div>`), cls).toEqual(['1:arbitrary-value']);
  }
});

test('a colour class that is not a theme role is caught anywhere in src/ (ADR-0006)', () => {
  const bad = [
    // Colour names, Tailwind's and the guidelines'. Each renders nothing.
    'bg-indigo', 'text-white', 'border-t-light-grey', 'outline-medium-grey', 'text-gray-500', 'bg-red-600',
    'bg-sky-500', 'text-indigo-600', 'bg-rose-500', 'bg-lime-400', 'text-fuchsia-500', 'bg-red',
    // A typo'd role and an arbitrary colour.
    'bg-cta-hovr', 'hover:text-[white]', 'fill-[red]', 'decoration-blue', 'ring-black', 'caret-pink', 'shadow-black', 'divide-gray-200', 'via-white',
  ];
  for (const cls of bad) {
    expect(rules('src/pages/index.astro', `<div class="flex ${cls}"></div>`), cls).toEqual(['1:colour-class']);
  }
  expect(rules('src/components/Card.tsx', "const c = cn('px-4', 'bg-sky-500');")).toEqual(['1:colour-class']);
  expect(rules('src/components/Card.jsx', '<div className="text-indigo-600" />')).toEqual(['1:colour-class']);
});

test('a role with an opacity modifier is caught: a tint is a role of its own', () => {
  for (const cls of ['bg-inverse/10', 'hover:border-inverse/40', 'from-scrim/80', 'bg-primary/[0.2]']) {
    expect(rules('src/components/Card.astro', `<div class="${cls}"></div>`), cls).toEqual(['1:colour-opacity']);
  }
});

test('theme roles and non-colour utilities are allowed', () => {
  const good =
    'bg-cta text-cta-foreground border-border text-heading bg-pillar-fill text-pillar-text decoration-step-underline bg-band-dark text-current text-xl text-center border-2 border-t-4 ring-0 outline-offset-2 outline-2 bg-gradient-to-r from-hero-shade-start decoration-4 shadow-none bg-cover fill-none stroke-2 border-x';
  expect(rules('src/components/Card.astro', `<div class="${good}"></div>`)).toEqual([]);
  expect(rules('src/components/Ring.astro', '<path stroke="currentColor" stroke-width="35" fill="none" />')).toEqual([]);
});

test('colour values and keywords are caught anywhere in src/, except theme.css', () => {
  expect(rules('src/styles/global.css', 'a { color: #7342FF; background: rgb(20 31 38); }')).toEqual(['1:hex', '1:colour-function']);
  expect(rules('src/data/pillars.ts', "const c = 'rgba(0, 0, 0, 0.5)';")).toEqual(['1:colour-function']);
  expect(rules('src/styles/global.css', 'a { color: white; }')).toEqual(['1:colour-keyword']);
  expect(rules('src/components/Card.astro', '<path fill="white" />')).toEqual(['1:colour-keyword']);
  expect(rules('src/components/Card.astro', '<p style="background-color: red">x</p>')).toEqual(['1:colour-keyword']);
  expect(rules('src/styles/global.css', 'a { background: color-mix(in srgb, white 10%, transparent); }')).toEqual(['1:colour-function']);
  expect(rules('src/styles/global.css', 'a { color: var(--heading); fill: currentColor; }')).toEqual([]);
  expect(rules('src/styles/theme.css', '--cta: rgb(194 240 15); --page: #ffffff; color: white;')).toEqual([]);
});

test('outside Components and layouts, only the colour and arbitrary-value rules apply', () => {
  expect(rules('src/pages/index.astro', '<svg></svg>')).toEqual([]);
  expect(rules('src/pages/index.astro', '<div class="p-[13px]"></div>')).toEqual(['1:arbitrary-value']);
  expect(rules('src/styles/global.css', '@keyframes spin {}')).toEqual([]);
});

// ADR-0007: imports never point up a layer.
const structure = (path: string, text: string) => structureViolations(path, text).map((v) => `${v.line}:${v.rule}`);

test('an import up a layer is caught, with its line', () => {
  expect(structure('src/components/atoms/Tag.astro', "---\nimport Pager from '../molecules/Pager.astro';\n---")).toEqual(['2:import-direction']);
  expect(structure('src/components/molecules/Pager.astro', "import Hero from '../organisms/Hero.astro';")).toEqual(['1:import-direction']);
  expect(structure('src/components/lib/card.ts', "import Icon from '../atoms/Icon.astro';")).toEqual(['1:import-direction']);
  expect(structure('src/components/organisms/Hero.astro', "import Base from '../../layouts/Base.astro';")).toEqual(['1:import-direction']);
  expect(structure('src/components/molecules/Pager.astro', "import X from '@/components/organisms/Hero.astro';")).toEqual(['1:import-direction']);
});

test('imports from the same layer or lower pass', () => {
  const text = [
    "import { Card } from '@/components/ui/card';",
    "import Icon from '../atoms/Icon.astro';",
    "import Slider from './Slider.astro';",
    "import { focusOutline } from '../lib/button';",
    "import { pillars } from '../../data/pillars';",
  ].join('\n');
  expect(structure('src/components/molecules/BlogPostCard.astro', text)).toEqual([]);
  expect(structure('src/components/organisms/Sections.astro', "import IntroSection from './sections/IntroSection.astro';")).toEqual([]);
});

test('a Component outside the layers is caught', () => {
  expect(structure('src/components/Card.astro', '<div></div>')).toEqual(['1:component-layer']);
  expect(structure('src/components/ui/button/button.astro', "import X from '../../organisms/Hero.astro';")).toEqual([]);
});

test('src/ follows the Toolkit rules (ADR-0005), the colour rule (ADR-0006) and the layers (ADR-0007)', async () => {
  const found = await checkRepo();
  expect(found.map(formatViolation), 'run `npm run check:toolkit` for the list').toEqual([]);
});
