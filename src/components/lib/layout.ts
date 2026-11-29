// Shared by the Band and Container atoms: the vertical spacing and widths of
// a page's sections.

import type { Space } from '../../lib/space-steps';

export type { Space };

// The classes of each vertical padding step (named in src/lib/space-steps.ts):
// its size in px on phones, then from 1024px ("72/112"), or one size for both
// ("60"). Live chesamel.com's section paddings, snapped to Tailwind's 4px
// scale (#43); the comment says where live uses each one. Written out in full
// so Tailwind sees the classes: [top, bottom].
const steps = {
  '0': ['', ''],
  // The client logo strip under the homepage hero.
  '40': ['pt-10', 'pb-10'],
  // A slim band, such as "Listen to Chesamel Unplugged".
  '48': ['pt-12', 'pb-12'],
  // The homepage stats strip.
  '56': ['pt-14', 'pb-14'],
  // Live's 60px: under the Network intro and Our Team's Insights.
  '60': ['pt-15', 'pb-15'],
  // Live's 19.5/48px: under Culture's values and What We Do's "Why Us".
  '20/48': ['pt-5 lg:pt-12', 'pb-5 lg:pb-12'],
  // Live's 19.5/64px: a page hero's foot, Contact's other locations.
  '20/64': ['pt-5 lg:pt-16', 'pb-5 lg:pb-16'],
  // Live's 31.2/104px: the foot of Contact's hero, under its form.
  '32/104': ['pt-8 lg:pt-26', 'pb-8 lg:pb-26'],
  // Live's 42/85px: above What We Do's intro.
  '44/84': ['pt-11 lg:pt-21', 'pb-11 lg:pb-21'],
  // Live's 46/105px: under What We Do's intro.
  '48/104': ['pt-12 lg:pt-26', 'pb-12 lg:pb-26'],
  // Live's 50.7/168px: Who We Are's intro, above Our Network's partners.
  '52/168': ['pt-13 lg:pt-42', 'pb-13 lg:pb-42'],
  // Live's 55/70px: an Indigo band (newsletter, "Discover our approach").
  '56/72': ['pt-14 lg:pt-18', 'pb-14 lg:pb-18'],
  // Live's 60/117px: above What We Do's tabs.
  '60/116': ['pt-15 lg:pt-29', 'pb-15 lg:pb-29'],
  // Live's 60/130px: Culture's vision, a legal page's text, What We Do's delivery.
  '60/128': ['pt-15 lg:pt-32', 'pb-15 lg:pb-32'],
  // Listings and an Insight's own page.
  '64/80': ['pt-16 lg:pt-20', 'pb-16 lg:pb-20'],
  // Live's 128px: the foot of an Insight's hero with no meta row (#44).
  '128': ['pt-32', 'pb-32'],
  // Live's 70/110px: most content Sections. The default.
  '72/112': ['pt-18 lg:pt-28', 'pb-18 lg:pb-28'],
  // An Insight's hero.
  '80/128': ['pt-20 lg:pt-32', 'pb-20 lg:pb-32'],
  // Live's 80/150px: a Pillar's "How we work", Insights and Case Studies.
  '80/152': ['pt-20 lg:pt-38', 'pb-20 lg:pb-38'],
  // The top of an Insight's own hero under the header: live's 159/276px title
  // less its header (73/103px), #44.
  '88/172': ['pt-22 lg:pt-43', 'pb-22 lg:pb-43'],
  // Live's 85/160px: the closing call to action.
  '84/160': ['pt-21 lg:pt-40', 'pb-21 lg:pb-40'],
  // Live's 90/160px: What We Do's "Why Us".
  '88/160': ['pt-22 lg:pt-40', 'pb-22 lg:pb-40'],
  // The top of a page hero under the header: live's 200px less its header (73/103px).
  '128/96': ['pt-32 lg:pt-24', 'pb-32 lg:pb-24'],
  // The same for live's 239/240px heroes.
  '168/136': ['pt-42 lg:pt-34', 'pb-42 lg:pb-34'],
} as const satisfies Record<Space, readonly [string, string]>;

// A Band's padding: one step for top and bottom, or a step for each.
export type Spacing = Space | { top: Space; bottom: Space };

export const spacing = (space: Spacing) => {
  const { top, bottom } = typeof space === 'string' ? { top: space, bottom: space } : space;
  return [steps[top][0], steps[bottom][1]];
};

// Band backgrounds, theme roles (ADR-0006). light shows the page through.
export const tones = {
  light: '',
  muted: 'bg-surface',
  dark: 'bg-band-dark',
  indigo: 'bg-band-indigo',
  // Live's darkest band: the full-width "Join us" (Careers, Culture).
  deep: 'bg-band-deep',
} as const;
export type BandTone = keyof typeof tones;

// Content widths, each with the site's side gutters (20px, 24px from 640px).
export const widths = {
  // 1280px of content plus the gutters: most sections.
  wide: 'max-w-7xl',
  // 1024px: the Podcast listing and the style guide.
  medium: 'max-w-5xl',
  // 768px: reading width, for an Insight's page and Markdown bodies.
  narrow: 'max-w-3xl',
} as const;
export type Width = keyof typeof widths;

export const gutters = 'px-5 sm:px-6';

// The classes that centre content at `width` with the gutters: Container's,
// for an element that is itself the container (a breadcrumb's list).
export const contained = (width: Width = 'wide') => ['mx-auto', widths[width], gutters];

// A content Section's `tone` (src/content/page-schemas.ts) as a Band tone.
export const bandToneOf = { light: 'light', surface: 'muted', dark: 'dark', indigo: 'indigo', deep: 'deep' } as const satisfies Record<string, BandTone>;
