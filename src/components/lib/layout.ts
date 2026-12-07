// Shared by the Band and Container atoms: the vertical spacing and widths of
// a page's sections.

import type { Space } from '../../lib/space-steps';

export type { Space };

// The classes of each vertical padding step (named in src/lib/space-steps.ts
// by its role): Tailwind's standard step nearest live's padding on phones,
// then from 1024px (ADR-0015, ADR-0007); the comment gives live's px and
// where it is used. Written out in full so Tailwind sees the classes:
// [top, bottom].
const steps = {
  none: ['', ''],
  // Live's 16px: the homepage's "Where we are" map band (#542).
  map: ['pt-4', 'pb-4'],
  // Live's 40px: the client logo strip under the homepage hero, an Insight
  // hero's foot over its meta row.
  strip: ['pt-10', 'pb-10'],
  // Live's 48px: the footer, a slim band.
  slim: ['pt-12', 'pb-12'],
  // Live's 60px: under the Network intro and Our Team's Insights.
  short: ['pt-16', 'pb-16'],
  // Live's 19.5/48px: under Culture's values and What We Do's "Why Us".
  gutter: ['pt-5 lg:pt-12', 'pb-5 lg:pb-12'],
  // Live's 19.5/64px: a page hero's foot, Contact's other locations.
  'hero-foot': ['pt-5 lg:pt-16', 'pb-5 lg:pb-16'],
  // Live's 31.2/104px: an Insight's own page, the foot of Contact's hero.
  article: ['pt-8 lg:pt-28', 'pb-8 lg:pb-28'],
  // Live's 42/85px: above What We Do's intro.
  'intro-top': ['pt-11 lg:pt-20', 'pb-11 lg:pb-20'],
  // Live's 46/105px: under What We Do's intro, the stats strip.
  intro: ['pt-12 lg:pt-28', 'pb-12 lg:pb-28'],
  // Live's 50.7/168px: Who We Are's intro, above Our Network's partners.
  partners: ['pt-14 lg:pt-44', 'pb-14 lg:pb-44'],
  // Live's 55/70px: an Indigo band (newsletter, "Discover our approach").
  indigo: ['pt-14 lg:pt-16', 'pb-14 lg:pb-16'],
  // Live's 70/110px: most content Sections (the default), and its 60/117px
  // above What We Do's tabs.
  section: ['pt-16 lg:pt-28', 'pb-16 lg:pb-28'],
  // Live's 60/130px: Culture's vision, a legal page's text, What We Do's delivery.
  feature: ['pt-16 lg:pt-32', 'pb-16 lg:pb-32'],
  // Live's 64/80px: listings and the style guide.
  listing: ['pt-16 lg:pt-20', 'pb-16 lg:pb-20'],
  // Live's 126px: the Pillar cards' "How we add value"; 128px: the foot of an
  // Insight's hero with no meta row (#44).
  pillars: ['pt-32', 'pb-32'],
  // Live's 80/150px: a Pillar's "How we work", Insights and Case Studies.
  wide: ['pt-20 lg:pt-36', 'pb-20 lg:pb-36'],
  // The top of an Insight's own hero under the header: live's 159/276px title
  // less its header (73/103px), #44.
  'insight-hero': ['pt-20 lg:pt-44', 'pb-20 lg:pb-44'],
  // The top of an open role's hero under the header: live's 172/284px title
  // less its header (73/103px), ticket 342.
  'role-hero': ['pt-24 lg:pt-44', 'pb-24 lg:pb-44'],
  // Live's 85/160px: the closing call to action.
  cta: ['pt-20 lg:pt-40', 'pb-20 lg:pb-40'],
  // Live's 90/160px: What We Do's "Why Us", an office's head.
  'why-us': ['pt-24 lg:pt-40', 'pb-24 lg:pb-40'],
  // The top of a page hero under the header: live's 200px less its header (73/103px).
  hero: ['pt-32 lg:pt-24', 'pb-32 lg:pb-24'],
  // The same for live's 239px heroes (a listing's, Culture's, a Service's,
  // Contact's): 166px, then 132px from lg and 136px from xl, where the header
  // is taller (ticket 381). A listing's and Culture's foot is `feature`.
  'hero-tall': ['pt-40 lg:pt-32 xl:pt-36', 'pb-40 lg:pb-36'],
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
  // 1280px with the gutters, Tailwind's own max-w-7xl: most sections. Live's
  // column is 1280px of content plus the gutters (1328px); max-w-7xl is the
  // nearest named container (ADR-0015, #754).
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
