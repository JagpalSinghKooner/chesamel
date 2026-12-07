// Enforces ADR-0005's Toolkit rules on our own Components and layouts:
// no inline <svg> (use Icon or a design-system logo), no @keyframes outside
// the few files allowed them, and no Tailwind arbitrary value or variant
// (use Tailwind's scale): p-[13px], gap-[8%], min-[1000px]:, [&>li]:. The few
// that no class expresses are allowed by name in ARBITRARY_ALLOWED. The
// arbitrary rule also covers src/pages/.
//
// And ADR-0006's colour rule, everywhere in src/ except src/styles/theme.css,
// the one file that holds colours:
//   - every colour utility (bg-, text-, border-, ring-, outline-, fill-,
//     stroke-, decoration-, accent-, caret-, from-, via-, to-, divide-,
//     placeholder-, shadow- and the like) names a theme role defined in
//     theme.css. A colour name (bg-sky-500, text-white), a typo (bg-cta-hovr)
//     or an arbitrary colour (text-[white]) renders nothing, so it fails here;
//   - no opacity modifier on a colour (bg-inverse/10): a tint is a role too;
//   - no hex, rgb(), hsl(), oklch(), color-mix() or other colour function;
//   - no CSS colour keyword in a style or attribute (color: white, fill="red").
//
//   npm run check:toolkit
//
// And ADR-0007's structure, in src/components/:
//   - every Component sits in a layer: atoms/, molecules/, organisms/ (or
//     lib/ for non-visual helpers, ui/ for the Fulldev copies);
//   - imports never point up a layer. An atom imports atoms, lib/ and ui/; a
//     molecule also molecules; an organism also organisms. Nothing in
//     src/components/ imports a page or a layout.
//
// And ADR-0015's sizes (#754): Tailwind's own standard steps only.
//   - size-token: no custom size token in a stylesheet in src/ (--text-*,
//     --spacing, --spacing-*, --container-*, --grid-*, --aspect-*,
//     --breakpoint-*, and --radius-* beyond Tailwind's own names, which the
//     Fulldev corners set from --radius);
//   - size-step: in Components, layouts and pages, a spacing or sizing class
//     (p-, m-, gap-, w-, h-, size-, basis-, inset-, top-, translate-…) takes
//     a step in STANDARD_STEPS, a fraction over 2, 3, 4, 5, 6 or 12, or a
//     named value (full, screen, the max-w-* containers…); grid-cols-* and
//     col-span-* take 1 to 12;
//   - aspect-ratio: aspect-square, aspect-video, aspect-auto or a ratio in
//     COMMON_RATIOS;
//   - inline-style-size: no size in a style attribute (style="width: 40px");
//     JavaScript run-time sizes in a <script> stay (decision 10).
//
// And ADR-0015 decision 8 (#756): Tailwind's own classes only.
//   - custom-css: no CSS rule, @utility, @custom-variant or @keyframes in a
//     stylesheet in src/, and no <style> block in a Component, layout or
//     page, except what Tailwind can't express: KEPT_CSS, KEPT_KEYFRAMES and
//     KEPT_STYLE_BLOCKS, each by name with its reason;
//   - unused-role: theme.css keeps only the colour roles the site uses.
//
// Prints each violation as file:line and exits 1 if there are any. The
// Playwright spec tests/toolkit-check.spec.ts runs the same check, so
// `Build and test` fails on a violation too.

import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Violation {
  file: string;
  line: number;
  rule:
    | 'inline-svg'
    | 'hex'
    | 'colour-function'
    | 'colour-keyword'
    | 'colour-class'
    | 'colour-opacity'
    | 'keyframes'
    | 'arbitrary-value'
    | 'size-token'
    | 'size-step'
    | 'aspect-ratio'
    | 'inline-style-size'
    | 'custom-css'
    | 'unused-role'
    | 'import-direction'
    | 'component-layer';
  text: string;
}

const ROOT = fileURLToPath(new URL('../', import.meta.url));

const CHECKED = ['src/components/', 'src/layouts/'];
// The colour rules cover all of src/, except the one file that holds colours.
const COLOUR_CHECKED = 'src/';
const THEME = 'src/styles/theme.css';
// The Fulldev copies stay as delivered (ADR-0005), so no rule applies to them.
const VENDORED = 'src/components/ui/';
// Icon draws every icon; BrandmarkRings animates each ring, so it stays inline.
// WhereWeAre draws the world map inline, so its grey dots can turn Lime on
// hover as live's (ADR-0005's one picture exception, #629, #564).
const SVG_ALLOWED = new Set(['src/components/atoms/Icon.astro', 'src/components/atoms/BrandmarkRings.astro', 'src/components/organisms/home/WhereWeAre.astro']);
// global.css is outside the checked folders, so it needs no entry here.
const KEYFRAMES_ALLOWED = new Set(['src/components/atoms/BrandmarkRings.astro', 'src/components/organisms/Hero.astro']);
// Code and styles, where classes live. Content (Markdown) is prose, so only
// raw colour values are looked for there.
const CODE = /\.(?:astro|ts|tsx|js|jsx|mjs|css|html)$/;

const rules: { rule: Violation['rule']; pattern: RegExp; skip?: Set<string> }[] = [
  { rule: 'inline-svg', pattern: /<svg[\s>]/, skip: SVG_ALLOWED },
  { rule: 'keyframes', pattern: /@keyframes\b/, skip: KEYFRAMES_ALLOWED },
];

// ---- Arbitrary values (ADR-0005, Toolkit) ----

// The arbitrary rule's folders: our Components, layouts and pages.
const ARBITRARY_CHECKED = [...CHECKED, 'src/pages/'];
// Sizes and breakpoints, always caught: p-[13px], top-[-10px], min-[1000px]:.
const ARBITRARY_SIZE = /-\[-?\d*\.?\d+(?:px|rem|em)\]|(?<![\w-])(?:min|max)-\[/;
// Any other arbitrary value or variant: name-[value], or a bracket of its own
// ([&>li]:, [--x:1], [mask:none]). TypeScript's list[0] and string[] have no
// dash before the bracket, so they don't match.
const ARBITRARY = /(?<![\w\]])(?:([\w-]+-)\[([^\]\s'"`]+)\]|\[([&-][^\]\s'"`]*|[a-z-]+:[^\]\s'"`]+)\])/g;
// The only arbitrary variants allowed: attribute and state variants, which
// no class expresses, and which are not sizes. Every size, ratio and column
// track is Tailwind's own standard step instead (ADR-0015, #754); a named
// transition is a token in src/styles/global.css (ADR-0008, #65).
export const ARBITRARY_ALLOWED: { utility: RegExp; value: RegExp; why: string }[] = [
  { utility: /^(?:group-|peer-)?(?:not-)?(?:data|aria)-$/, value: /^[\w-]+(?:=[\w-]+)?$/, why: 'state variants on an attribute: data-[state=on]:, aria-[current=page]:' },
];

const arbitraryAllowed = (utility: string, value: string) => ARBITRARY_ALLOWED.some((a) => a.utility.test(utility) && a.value.test(value));

function arbitraryViolation(line: string): boolean {
  if (ARBITRARY_SIZE.test(line)) return true;
  for (const m of line.matchAll(ARBITRARY)) {
    // An arbitrary colour (text-[white]) is the colour rule's to report.
    if (m[1] && colourClassProblem(`${m[1]}[${m[2]}]`)) continue;
    if (m[3] !== undefined || !arbitraryAllowed(m[1], m[2])) return true;
  }
  return false;
}

// ---- Sizes (ADR-0015, #754) ----

// Tailwind's standard spacing and sizing steps, ADR-0015's list. An
// in-between step (pt-17.5, w-13) is refused.
export const STANDARD_STEPS = ['0', 'px', '0.5', '1', '1.5', '2', '2.5', '3', '3.5', '4', '5', '6', '7', '8', '9', '10', '11', '12', '14', '16', '20', '24', '28', '32', '36', '40', '44', '48', '52', '56', '60', '64', '72', '80', '96'];
const STEPS = new Set(STANDARD_STEPS);
// Fractions over Tailwind's usual denominators (w-1/2, basis-5/12,
// start-1/12, w-7/5); a live percentage as a fraction (basis-27/100) isn't one.
const FRACTION = /^\d+\/(?:2|3|4|5|6|12)$/;
// Tailwind's named containers (max-w-xl, w-2xl) and its other named sizes.
const CONTAINERS = ['3xs', '2xs', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl'];
const NAMED_SIZES = new Set([...CONTAINERS, 'auto', 'full', 'screen', 'svw', 'lvw', 'dvw', 'svh', 'lvh', 'dvh', 'min', 'max', 'fit', 'none', 'prose', 'px']);
// The spacing and sizing utilities, longer names first, so inset-x-0 isn't
// read as inset- with the value x-0.
const SIZE_UTILITY =
  /^-?(space-x|space-y|gap-x|gap-y|inset-x|inset-y|inset-s|inset-e|translate-x|translate-y|scroll-m[xytrblse]?|scroll-p[xytrblse]?|min-w|min-h|max-w|max-h|size|basis|indent|inset|top|right|bottom|left|start|end|gap|p[xytrblse]?|m[xytrblse]?|w|h)-(.+)$/;
// Only width and height utilities are read for a named value: a word after
// top- or end- in prose (end-to-end) is not a class.
const NAMED_CHECKED = new Set(['w', 'h', 'min-w', 'min-h', 'max-w', 'max-h', 'size', 'basis']);
// Column and row tracks: grid-cols-1 to grid-cols-12 and their spans.
const TRACK_UTILITY = /^(grid-cols|grid-rows|col-span|row-span|col-start|col-end|row-start|row-end)-(.+)$/;
const TRACK_NAMED = new Set(['none', 'subgrid', 'full', 'auto']);
// ADR-0015 decision 10: an aspect ratio takes the nearest common ratio.
export const COMMON_RATIOS = ['1/1', '2/1', '1/2', '3/2', '2/3', '4/3', '3/4', '5/4', '4/5', '16/9', '9/16', '21/9'];
const ASPECT_NAMED = new Set(['square', 'video', 'auto']);

export function sizeClassProblem(token: string): Violation['rule'] | undefined {
  const utility = utilityOf(token);
  const size = utility.match(SIZE_UTILITY);
  if (size) {
    const [, family, value] = size;
    // An arbitrary value or a CSS variable is the arbitrary rule's to judge.
    if (/^[[(]/.test(value)) return undefined;
    if (/^\d+(?:\.\d+)?$/.test(value)) return STEPS.has(value) ? undefined : 'size-step';
    if (/^\d+\/\d+$/.test(value)) return FRACTION.test(value) ? undefined : 'size-step';
    return NAMED_CHECKED.has(family) && !NAMED_SIZES.has(value) ? 'size-step' : undefined;
  }
  const track = utility.match(TRACK_UTILITY);
  if (track) {
    const value = track[2];
    if (/^[[(]/.test(value)) return undefined;
    const most = track[1].endsWith('start') || track[1].endsWith('end') ? 13 : 12;
    if (/^\d+$/.test(value)) return Number(value) >= 1 && Number(value) <= most ? undefined : 'size-step';
    return TRACK_NAMED.has(value) ? undefined : 'size-step';
  }
  const aspect = utility.match(/^aspect-(.+)$/);
  if (aspect && !/^[[(]/.test(aspect[1]) && !ASPECT_NAMED.has(aspect[1]) && !COMMON_RATIOS.includes(aspect[1])) return 'aspect-ratio';
  return undefined;
}

// A size in a style attribute, as CSS or as a JSX object: style="width: 40px",
// style={{ marginTop: 8 }}. A z-index or a colour variable is not a size.
const STYLE_ATTRIBUTE = /\bstyle\s*=\s*(\{\{[^}]*\}\}?|\{[^}]*\}|"[^"]*"|'[^']*'|`[^`]*`)/g;
const SIZE_PROPERTY =
  /^(?:(?:min|max)-?)?(?:width|height)$|^(?:padding|margin|inset)(?:-?[a-z]+)*$|^(?:(?:row|column)-?)?gap$|^(?:top|right|bottom|left)$|^(?:font-?size|line-?height|letter-?spacing|border-?radius|flex-?basis|aspect-?ratio)$/i;
export function inlineStyleSize(line: string): boolean {
  for (const m of line.matchAll(STYLE_ATTRIBUTE)) {
    for (const declaration of m[1].split(/[;,]/)) {
      if (!declaration.includes(':')) continue;
      const name = declaration.split(':')[0].replace(/[\s{}"'`]/g, '');
      if (SIZE_PROPERTY.test(name)) return true;
    }
  }
  return false;
}

// Tailwind's own names for a theme namespace's tokens; only the radius ones
// may be set here, since the Fulldev corners derive them from --radius
// (ADR-0005). Any other size token is custom.
const OWN_RADII = new Set(['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl']);
const SIZE_TOKEN = /(?:^|[\s;{])--(text|spacing|container|grid|aspect|breakpoint|radius)(-[\w-]+)?\s*:/g;
export function sizeTokenViolation(line: string): boolean {
  for (const m of line.matchAll(SIZE_TOKEN)) {
    const [, namespace, suffix] = m;
    // --radius itself is the Fulldev corners' one setting.
    if (namespace === 'radius' && (!suffix || OWN_RADII.has(suffix.slice(1)))) continue;
    return true;
  }
  return false;
}

// The parts of a line outside comments, spans blanked.
const outsideComments = (line: string, spans: [number, number][]) => spans.reduceRight((text, [start, end]) => text.slice(0, start) + ' '.repeat(end - start) + text.slice(end), line);

function sizeViolations(line: string, spans: [number, number][]): Violation['rule'][] {
  const code = outsideComments(line, spans);
  const found: Violation['rule'][] = [];
  if (inlineStyleSize(code)) found.push('inline-style-size');
  for (const token of tokens(code)) {
    const problem = sizeClassProblem(token);
    if (problem && !found.includes(problem)) found.push(problem);
  }
  return found;
}

// ---- Custom CSS (ADR-0015 decision 8, #756) ----

// Tailwind's own classes only: no custom class, @utility or CSS rule, and no
// <style> block. What Tailwind can't express is kept at its minimum, each
// piece listed here by name with its reason, and marked `kept: <name>` in a
// comment beside it. Anything else is refused.
export const KEPT_CSS: { name: string; file: string; selectors: (string | RegExp)[]; why: string }[] = [
  {
    name: 'theme-roles',
    file: 'src/styles/theme.css',
    selectors: [/^\[data-palette(?:="(?:live|brand)")?\]$/, /^\[data-accent="[a-z]+"\]$/],
    why: "the colour roles of each palette and each Pillar's accent, as CSS variables that the theme's colour classes read (ADR-0006)",
  },
  { name: 'radius', file: 'src/styles/global.css', selectors: [':root'], why: "Fulldev UI's one corner setting, --radius, which its radius tokens derive from (ADR-0005)" },
  { name: 'border-colour', file: 'src/styles/global.css', selectors: ['*'], why: "Fulldev's base layer: every border takes the `border` role unless a class names another; a class reaches only its own element" },
  { name: 'safari-summary-marker', file: 'src/styles/global.css', selectors: ['summary.list-none::-webkit-details-marker'], why: "hides Safari's own <summary> triangle, which no Tailwind variant reaches" },
  { name: 'details-height', file: 'src/styles/global.css', selectors: ['[data-details-expand]'], why: 'interpolate-size, so a Team Member bio can animate its height to `auto` (#94); Tailwind has no class for it' },
  { name: 'search-panel', file: 'src/styles/global.css', selectors: ['[data-search-panel]'], why: "Pagefind's Component UI is styled only through its own CSS variables" },
  { name: 'reduced-motion', file: 'src/styles/global.css', selectors: ['*, ::before, ::after'], why: "Fulldev's base: motion off on every element for visitors who ask for less (ADR-0015 decision 10)" },
  {
    name: 'scroll-reveal',
    file: 'src/styles/global.css',
    selectors: ['html.motion main > :not(:first-child):not([data-in-view])', 'html.motion main > :not(:first-child)'],
    why: "Sections fade and rise into view from their first paint, picked by place before any script runs (#718, ADR-0015 decision 10)",
  },
];
// Keyframe animations, defined in global.css's @theme beside their
// --animate-* tokens; Tailwind has none of these.
export const KEPT_KEYFRAMES: { name: string; why: string }[] = [
  { name: 'brandmark-turn', why: 'the brandmark rings turn once as they come into view (BrandmarkRings)' },
  { name: 'brandmark-spin', why: "the brandmark rings turn for ever behind a hovered Team Member photo, as live's (ticket 289)" },
  { name: 'word-out', why: "the homepage hero's word slides out upwards (Hero)" },
  { name: 'word-in', why: "the homepage hero's next word slides in from below (Hero)" },
];
// <style> blocks: only these files may have one.
export const KEPT_STYLE_BLOCKS: { name: string; file: string; why: string }[] = [
  {
    name: 'tabs-without-javascript',
    file: 'src/components/organisms/sections/TabsSection.astro',
    why: "without JavaScript every tab panel shows: a <noscript> stylesheet in Tailwind's base layer, since only an !important there beats its [hidden] rule",
  },
];
// At-rules that hold rules or tokens rather than being one.
const CONTAINER_AT_RULES = /^@(?:import|plugin|theme|layer|media|supports|container)\b/;

const keptSelector = (file: string, selector: string) =>
  KEPT_CSS.some((k) => k.file === file && k.selectors.some((s) => (typeof s === 'string' ? s === selector : s.test(selector))));

// The text with every /* */ comment blanked, its line breaks kept.
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));

// Every rule and at-rule a stylesheet opens that isn't on the kept lists:
// a selector, an @utility or @custom-variant, or a @keyframes not listed.
export function customCssViolations(file: string, css: string): Violation[] {
  const found: Violation[] = [];
  const text = withoutComments(css);
  // What each open block is: a keyframes block's from/to aren't rules.
  const stack: ('keyframes' | 'other')[] = [];
  let prelude = '';
  let line = 1;
  let preludeLine = 1;
  for (const c of text) {
    if (c === '\n') line++;
    if (c === '{') {
      const head = prelude.trim().replace(/\s+/g, ' ');
      const at = preludeLine;
      prelude = '';
      if (stack.includes('keyframes')) {
        stack.push('other');
        continue;
      }
      const keyframes = head.match(/^@keyframes\s+([\w-]+)/);
      if (keyframes) {
        if (!KEPT_KEYFRAMES.some((k) => k.name === keyframes[1])) found.push({ file, line: at, rule: 'custom-css', text: head });
        stack.push('keyframes');
        continue;
      }
      stack.push('other');
      if (head.startsWith('@') ? !CONTAINER_AT_RULES.test(head) : !keptSelector(file, head)) found.push({ file, line: at, rule: 'custom-css', text: head });
      continue;
    }
    if (c === '}' || c === ';') {
      if (c === '}') stack.pop();
      // A one-line custom variant: @custom-variant hocus (&:hover, &:focus);
      else if (/^@(?:custom-variant|utility)\b/.test(prelude.trim())) found.push({ file, line: preludeLine, rule: 'custom-css', text: prelude.trim() });
      prelude = '';
      continue;
    }
    if (!prelude.trim() && c.trim()) preludeLine = line;
    prelude += c;
  }
  return found;
}

// A <style> block in a Component, layout or page not on KEPT_STYLE_BLOCKS.
export function styleBlockViolations(file: string, text: string): Violation[] {
  if (!file.endsWith('.astro') || file.startsWith(VENDORED) || KEPT_STYLE_BLOCKS.some((k) => k.file === file)) return [];
  const found: Violation[] = [];
  text.split('\n').forEach((line, i) => {
    if (/<style[\s>]/.test(line)) found.push({ file, line: i + 1, rule: 'custom-css', text: line.trim() });
  });
  return found;
}

// ---- Colour roles in use (#756) ----

// theme.css's colour roles that nothing on the site uses: no colour class,
// `var(--…)` or `--…` name in `sources` reaches them, directly or through a
// variable that points at them (`--color-card: var(--panel)`, a Pillar's
// `--pillar: var(--accent-digital)`). The style guide, which shows every
// role, doesn't count. Returns each role's name.
export function unusedRoles(theme: string, sources: string[]): string[] {
  const css = withoutComments(theme);
  // Each custom property and the ones its value names.
  const points = new Map<string, Set<string>>();
  for (const m of css.matchAll(/(--[\w-]+)\s*:([^;{}]*)/g)) {
    const to = points.get(m[1]) ?? new Set<string>();
    for (const v of m[2].matchAll(/var\(\s*(--[\w-]+)/g)) to.add(v[1]);
    points.set(m[1], to);
  }
  const reached = new Set<string>();
  const reach = (name: string) => {
    if (reached.has(name)) return;
    reached.add(name);
    for (const next of points.get(name) ?? []) reach(next);
  };
  for (const source of sources) {
    for (const m of source.matchAll(/(?:var\(\s*|(?<![\w-]))(--[\w-]+)/g)) reach(m[1]);
    for (const token of tokens(source)) {
      const m = utilityOf(token).match(COLOUR_UTILITY);
      if (m) reach(`--color-${m[2].replace(/\/.*$/, '')}`);
    }
  }
  // A role is a palette variable with its own class (`--color-x: var(--x)`);
  // Fulldev's names pointing at another role (`--color-card: var(--panel)`)
  // are the UI kit's, which stays as it is (ADR-0015 decision 10).
  const isRole = (role: string) => points.get(`--color-${role}`)?.has(`--${role}`) ?? false;
  return [...themeRoles(theme)].filter((role) => isRole(role) && !reached.has(`--color-${role}`) && !reached.has(`--${role}`));
}

// Files that only show the roles, so they don't count as using one.
const ROLE_SHOWCASES = new Set([THEME, 'src/design-system/colours.ts', 'src/pages/style-guide.astro']);

// ---- Colour ----

// Every colour utility theme.css defines: `--color-<name>` in its @theme blocks.
export function themeRoles(css: string): Set<string> {
  return new Set([...css.matchAll(/--color-([\w-]+)\s*:/g)].map((m) => m[1]).filter((name) => name !== '*'));
}
// theme.css also maps `black` to the scrim role, for the Fulldev copies'
// `bg-black/10` overlays only (ADR-0005), so our code may not use it.
const VENDOR_ONLY = ['black'];
const ROLES = new Set([...themeRoles(readFileSync(join(ROOT, THEME), 'utf8'))].filter((r) => !VENDOR_ONLY.includes(r)));

// The type sizes global.css names (ADR-0008, R4): `--text-quote` gives
// text-quote, a size, not a colour. Their `--line-height` partners aren't sizes.
export function themeTextSizes(css: string): Set<string> {
  return new Set([...css.matchAll(/--text-([\w-]+)\s*:/g)].map((m) => m[1]).filter((name) => !name.includes('--')));
}
const TEXT_SIZES = themeTextSizes(readFileSync(join(ROOT, 'src/styles/global.css'), 'utf8'));

// Not an HTML entity (&#8217;) and not a longer word (#main, #faded).
const HEX = /(?<![&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi;
const rawRules: { rule: Violation['rule']; pattern: RegExp }[] = [
  { rule: 'colour-function', pattern: /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color)\(/i },
];

// The parts of a line inside a // or /* */ comment, as [start, end) spans,
// and whether a /* comment is still open at the line's end. `open` says one
// was open at its start. A // right after a colon (https://) is a URL, not a
// comment. Strings aren't tracked, so a /* inside one opens a comment too.
export function commentSpans(line: string, open = false): { spans: [number, number][]; open: boolean } {
  const spans: [number, number][] = [];
  let i = 0;
  while (i <= line.length) {
    if (open) {
      const end = line.indexOf('*/', i);
      if (end === -1) {
        spans.push([i, line.length]);
        return { spans, open: true };
      }
      spans.push([i, end + 2]);
      i = end + 2;
      open = false;
      continue;
    }
    const block = line.indexOf('/*', i);
    const lineComment = line.slice(i).search(/(?<!:)\/\//);
    const slashes = lineComment === -1 ? -1 : lineComment + i;
    if (slashes !== -1 && (block === -1 || slashes < block)) {
      spans.push([slashes, line.length]);
      break;
    }
    if (block === -1) break;
    const end = line.indexOf('*/', block + 2);
    if (end === -1) {
      spans.push([block, line.length]);
      return { spans, open: true };
    }
    spans.push([block, end + 2]);
    i = end + 2;
  }
  return { spans, open: false };
}

// A hex colour on a line. A ticket number (#340, #2740) inside a // or /* */
// comment reads as an all-digit hex, so there only #<digits> is let through;
// a real hex colour, all-digit ones such as #333 included, fails everywhere
// else, and #fff fails in a comment too (#420).
function hexViolation(line: string, spans: [number, number][]): boolean {
  for (const m of line.matchAll(HEX)) {
    const at = m.index ?? 0;
    const inComment = spans.some(([start, end]) => at >= start && at < end);
    if (!(inComment && /^#\d+$/.test(m[0]))) return true;
  }
  return false;
}

// A colour property or attribute set to a word: color: white, fill="red".
const COLOUR_PROPERTY =
  /\b(?:color|background(?:-color)?|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?-color|outline-color|text-decoration-color|column-rule-color|accent-color|caret-color|fill|stroke|stop-color|flood-color|lighting-color)\s*[:=]\s*["'{`]?\s*([a-z][a-z-]*)(?![\w(-])/gi;
const NOT_A_COLOUR = new Set(['var', 'currentcolor', 'inherit', 'initial', 'unset', 'revert', 'transparent', 'none', 'url', 'auto']);

// Tailwind's colour utilities. `border-x`, `border-t` and the like take a side.
const COLOUR_UTILITY =
  /^-?(bg|text|border(?:-[xytrblse])?|outline|ring|ring-offset|inset-ring|fill|stroke|decoration|accent|caret|from|via|to|divide|placeholder|shadow|inset-shadow|drop-shadow)-(.+)$/;

// The same utilities' values that are not colours.
const sizes = ['2xs', 'xs', 'sm', 'base', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl'];
const NON_COLOUR: Record<string, string[]> = {
  bg: ['none', 'fixed', 'local', 'scroll', 'auto', 'cover', 'contain', 'center', 'top', 'bottom', 'left', 'right', 'left-top', 'left-bottom', 'right-top', 'right-bottom', 'repeat', 'repeat-x', 'repeat-y', 'repeat-round', 'repeat-space', 'no-repeat', 'radial', 'conic'],
  text: [...sizes, 'left', 'center', 'right', 'justify', 'start', 'end', 'wrap', 'nowrap', 'balance', 'pretty', 'ellipsis', 'clip'],
  border: ['solid', 'dashed', 'dotted', 'double', 'hidden', 'none', 'collapse', 'separate', 'x', 'y', 't', 'r', 'b', 'l', 's', 'e'],
  outline: ['none', 'hidden', 'solid', 'dashed', 'dotted', 'double'],
  ring: ['inset'],
  'inset-ring': [],
  'ring-offset': [],
  fill: ['none', 'rule'],
  // stroke-width="35" and the like, as SVG attributes.
  stroke: ['none', 'width', 'linecap', 'linejoin', 'dasharray', 'dashoffset', 'miterlimit', 'opacity'],
  decoration: ['solid', 'double', 'dotted', 'dashed', 'wavy', 'auto', 'from-font', 'clone', 'slice'],
  accent: ['auto'],
  caret: ['auto'],
  from: [],
  via: [],
  to: [],
  divide: ['x', 'y', 'x-reverse', 'y-reverse', 'solid', 'dashed', 'dotted', 'double', 'none'],
  placeholder: [],
  shadow: [...sizes, 'none', 'inner'],
  'inset-shadow': [...sizes, 'none'],
  'drop-shadow': [...sizes, 'none'],
};
const NON_COLOUR_PREFIX: Record<string, string[]> = {
  bg: ['clip-', 'origin-', 'blend-', 'gradient-to-', 'linear-', 'radial-', 'conic-', 'position-', 'size-'],
  border: ['spacing-'],
  outline: ['offset-'],
};
const ALWAYS = new Set(['current', 'inherit', 'transparent']);

// The candidate class names on a line: anything between spaces, quotes and
// the punctuation of class:list arrays and objects.
const tokens = (line: string) => line.split(/[\s'"`{},;=]+/).filter(Boolean);

// The utility part of a class: after its variants (hover:, md:, group-hover/x:),
// without a ! for important.
function utilityOf(raw: string): string {
  // Brackets and parentheses left over from the code around a class.
  let token = raw.replace(/^[[(]+(?=[a-z!-])/, '');
  const count = (c: string) => token.split(c).length - 1;
  while (/[\])]$/.test(token) && count(token.endsWith(']') ? ']' : ')') > count(token.endsWith(']') ? '[' : '(')) token = token.slice(0, -1);
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const c = token[i];
    if (c === '[' || c === '(') depth++;
    else if (c === ']' || c === ')') depth--;
    else if (c === ':' && depth === 0) start = i + 1;
  }
  return token.slice(start).replace(/^!|!$/g, '');
}

export function colourClassProblem(token: string, roles: Set<string> = ROLES): Violation['rule'] | undefined {
  const utility = utilityOf(token);
  const m = utility.match(COLOUR_UTILITY);
  if (!m) return undefined;
  const kind = m[1].startsWith('border') ? 'border' : m[1];
  let value = m[2];
  const alpha = value.match(/^(.*?)\/(\d+|\[[^\]]*\]|\([^)]*\))$/);
  if (alpha) value = alpha[1];
  if (roles.has(value) || ALWAYS.has(value)) return alpha ? 'colour-opacity' : undefined;
  if (NON_COLOUR[kind]?.includes(value) || NON_COLOUR_PREFIX[kind]?.some((p) => value.startsWith(p))) return undefined;
  if (kind === 'text' && TEXT_SIZES.has(value)) return undefined;
  // Widths, sizes and stops: border-2, ring-offset-2, from-10%, decoration-4.
  if (/^\d/.test(value)) return undefined;
  // Arbitrary values: only non-colours, such as text-[length:inherit].
  if (/^[[(](?:length|url|number|percentage|image|position|size|family-name|weight):/.test(value) || /^\[url\(|^\[\d|^\(--(?:spacing|container|radius|text|tw-)/.test(value)) return undefined;
  return 'colour-class';
}

function colourViolations(file: string, line: string, spans: [number, number][]): Violation['rule'][] {
  const found: Violation['rule'][] = [];
  if (hexViolation(line, spans)) found.push('hex');
  for (const { rule, pattern } of rawRules) if (pattern.test(line)) found.push(rule);
  if (!CODE.test(file)) return found;
  for (const m of line.matchAll(COLOUR_PROPERTY)) {
    if (!NOT_A_COLOUR.has(m[1].toLowerCase())) {
      found.push('colour-keyword');
      break;
    }
  }
  // Comments may name a role in passing (`border-strong`); they render nothing.
  if (/^\s*(?:\/\/|\/\*|\*|\{\/\*|<!--)/.test(line)) return found;
  for (const token of tokens(line)) {
    const problem = colourClassProblem(token);
    if (problem && !found.includes(problem)) found.push(problem);
  }
  return found;
}

// ---- Structure (ADR-0007) ----

const COMPONENTS = 'src/components/';
// Each layer's rank: a file may import from its own rank or lower.
const LAYERS: Record<string, number> = { ui: 0, lib: 0, atoms: 1, molecules: 2, organisms: 3 };
const ABOVE_COMPONENTS = ['src/pages/', 'src/layouts/'];

// The layer a file in src/components/ sits in, or undefined at the top level.
const layerOf = (file: string) => {
  const folder = file.slice(COMPONENTS.length).split('/')[0];
  return folder in LAYERS && file.slice(COMPONENTS.length).includes('/') ? folder : undefined;
};

// The repo path an import points at, for relative and @/ imports.
function importTarget(file: string, spec: string): string | undefined {
  if (spec.startsWith('@/')) return posix.join('src', spec.slice(2));
  if (spec.startsWith('.')) return posix.normalize(posix.join(posix.dirname(file), spec));
  return undefined;
}

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g;

export function structureViolations(file: string, text: string): Violation[] {
  if (!file.startsWith(COMPONENTS) || file.startsWith(VENDORED) || !CODE.test(file)) return [];
  const layer = layerOf(file);
  if (!layer) return [{ file, line: 1, rule: 'component-layer', text: `${file} is not in atoms/, molecules/, organisms/ or lib/` }];
  const found: Violation[] = [];
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(IMPORT)) {
      const target = importTarget(file, m[1]);
      if (!target) continue;
      const up = ABOVE_COMPONENTS.some((dir) => target.startsWith(dir)) || (target.startsWith(COMPONENTS) && (LAYERS[layerOf(target) ?? ''] ?? 0) > LAYERS[layer]);
      if (up) found.push({ file, line: i + 1, rule: 'import-direction', text: line.trim() });
    }
  });
  return found;
}

export function findViolations(file: string, text: string): Violation[] {
  if (file.startsWith(VENDORED)) return [];
  const toolkit = CHECKED.some((dir) => file.startsWith(dir));
  const arbitrary = ARBITRARY_CHECKED.some((dir) => file.startsWith(dir)) && CODE.test(file);
  const colour = file.startsWith(COLOUR_CHECKED) && file !== THEME;
  // Every stylesheet in src/, the theme files included (ADR-0015, #754).
  const stylesheet = file.startsWith(COLOUR_CHECKED) && file.endsWith('.css');
  const found: Violation[] = [];
  // Comments are read only in code; Markdown is prose, where /* is just text.
  let open = false;
  text.split('\n').forEach((line, i) => {
    let spans: [number, number][] = [];
    if (CODE.test(file)) ({ spans, open } = commentSpans(line, open));
    if (colour) for (const rule of colourViolations(file, line, spans)) found.push({ file, line: i + 1, rule, text: line.trim() });
    if (arbitrary && arbitraryViolation(line)) found.push({ file, line: i + 1, rule: 'arbitrary-value', text: line.trim() });
    if (arbitrary) for (const rule of sizeViolations(line, spans)) found.push({ file, line: i + 1, rule, text: line.trim() });
    if (stylesheet && sizeTokenViolation(outsideComments(line, spans))) found.push({ file, line: i + 1, rule: 'size-token', text: line.trim() });
    if (!toolkit) return;
    for (const { rule, pattern, skip } of rules) {
      if (!skip?.has(file) && pattern.test(line)) found.push({ file, line: i + 1, rule, text: line.trim() });
    }
  });
  return found;
}

async function* walk(dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

// Images and fonts are not text, so they are not read.
const TEXT = /\.(?:astro|ts|tsx|js|jsx|mjs|css|md|mdx|json|html|svg)$/;

// The custom CSS rules for one file: a stylesheet's rules and a Component's,
// layout's or page's <style> blocks (#756).
export function customStyleViolations(file: string, text: string): Violation[] {
  if (file.startsWith(COLOUR_CHECKED) && file.endsWith('.css')) return customCssViolations(file, text);
  return styleBlockViolations(file, text);
}

// theme.css's roles that nothing uses, each at its `--color-` line.
export function unusedRoleViolations(theme: string, sources: string[]): Violation[] {
  const lines = theme.split('\n');
  return unusedRoles(theme, sources).map((role) => {
    const at = lines.findIndex((l) => new RegExp(`--color-${role}\\s*:`).test(l));
    return { file: THEME, line: at + 1, rule: 'unused-role' as const, text: `${role}: no class or variable on the site uses it; remove it from both palettes, the @theme block and src/design-system/colours.ts` };
  });
}

export async function checkRepo(): Promise<Violation[]> {
  const found: Violation[] = [];
  const sources: string[] = [];
  let theme = '';
  for await (const path of walk(join(ROOT, COLOUR_CHECKED))) {
    const file = relative(ROOT, path).split(sep).join('/');
    if (!TEXT.test(file)) continue;
    const text = await readFile(path, 'utf8');
    found.push(...findViolations(file, text), ...structureViolations(file, text), ...customStyleViolations(file, text));
    if (file === THEME) theme = text;
    else if (!ROLE_SHOWCASES.has(file)) sources.push(text);
  }
  found.push(...unusedRoleViolations(theme, sources));
  return found;
}

export const formatViolation = (v: Violation) => `${v.file}:${v.line}: ${v.rule}: ${v.text}`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = await checkRepo();
  for (const v of found) console.error(formatViolation(v));
  if (found.length) {
    console.error(`\n${found.length} Toolkit rule violation(s). See docs/adr/0005-build-components-on-fulldev-ui.md, Toolkit, docs/adr/0006-copy-live-colours-through-theme-roles.md and docs/adr/0007-atomic-components-semantic-html-dry.md.`);
    process.exit(1);
  }
  console.log('Toolkit rules: no violations.');
}
