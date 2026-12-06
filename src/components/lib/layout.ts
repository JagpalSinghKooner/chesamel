// Shared by the Band and Container atoms: the vertical spacing and widths of
// a page's sections.

import type { Space } from '../../lib/space-steps';

export type { Space };

// The classes of each vertical padding step (named in src/lib/space-steps.ts):
// its size in px on phones, then from 1024px ("70/110"), or one size for both
// ("60"). Live chesamel.com's section paddings, copied exactly (ADR-0008, R4:
// any quarter step is a whole px); the comment says where live uses each one.
// Written out in full so Tailwind sees the classes: [top, bottom].
const steps = {
  '0': ['', ''],
  // Live's 16px (`py-4`): the homepage's "Where we are" map band (#542).
  '16': ['pt-4', 'pb-4'],
  // The client logo strip under the homepage hero.
  '40': ['pt-10', 'pb-10'],
  // A slim band, such as "Listen to Chesamel Unplugged".
  '48': ['pt-12', 'pb-12'],
  // The homepage stats strip.
  '56': ['pt-14', 'pb-14'],
  // Live's 60px: under the Network intro and Our Team's Insights.
  '60': ['pt-15', 'pb-15'],
  // Live's 19.5/48px: under Culture's values and What We Do's "Why Us". On
  // phones live's 19.5px is its side gutter (5vw); ours is Tailwind's 20px,
  // as the site's gutters are (the Project Manager on #85).
  '20/48': ['pt-5 lg:pt-12', 'pb-5 lg:pb-12'],
  // Live's 19.5/64px: a page hero's foot, Contact's other locations.
  '20/64': ['pt-5 lg:pt-16', 'pb-5 lg:pb-16'],
  // Live's 31.2/104px: the foot of Contact's hero, under its form.
  '32/104': ['pt-8 lg:pt-26', 'pb-8 lg:pb-26'],
  // Live's 42/85px: above What We Do's intro.
  '42/85': ['pt-10.5 lg:pt-21.25', 'pb-10.5 lg:pb-21.25'],
  // Live's 46/105px: under What We Do's intro.
  '46/105': ['pt-11.5 lg:pt-26.25', 'pb-11.5 lg:pb-26.25'],
  // Live's 50.7/168px: Who We Are's intro, above Our Network's partners.
  '52/168': ['pt-13 lg:pt-42', 'pb-13 lg:pb-42'],
  // Live's 55/70px: an Indigo band (newsletter, "Discover our approach").
  '55/70': ['pt-13.75 lg:pt-17.5', 'pb-13.75 lg:pb-17.5'],
  // Live's 60/117px: above What We Do's tabs.
  '60/117': ['pt-15 lg:pt-29.25', 'pb-15 lg:pb-29.25'],
  // Live's 60/130px: Culture's vision, a legal page's text, What We Do's delivery.
  '60/130': ['pt-15 lg:pt-32.5', 'pb-15 lg:pb-32.5'],
  // Listings and an Insight's own page.
  '64/80': ['pt-16 lg:pt-20', 'pb-16 lg:pb-20'],
  // Live's 126px: the Pillar cards' "How we add value" (the homepage, Our Work).
  '126': ['pt-31.5', 'pb-31.5'],
  // Live's 128px: the foot of an Insight's hero with no meta row (#44).
  '128': ['pt-32', 'pb-32'],
  // Live's 70/110px: most content Sections. The default.
  '70/110': ['pt-17.5 lg:pt-27.5', 'pb-17.5 lg:pb-27.5'],
  // Live's 80/150px: a Pillar's "How we work", Insights and Case Studies.
  '80/150': ['pt-20 lg:pt-37.5', 'pb-20 lg:pb-37.5'],
  // The top of an Insight's own hero under the header: live's 159/276px title
  // less its header (73/103px), #44. The four steps that sit under the header
  // take 4px off their top from lg to xl, where the header is 107px (ticket
  // 381), so the page below stays at live's place.
  '86/173': ['pt-21.5 lg:pt-42.25 xl:pt-43.25', 'pb-21.5 lg:pb-43.25'],
  // The top of an open role's hero under the header: live's 172/284px title
  // less its header (73/103px), ticket 342.
  '99/181': ['pt-24.75 lg:pt-44.25 xl:pt-45.25', 'pb-24.75 lg:pb-45.25'],
  // Live's 85/160px: the closing call to action.
  '85/160': ['pt-21.25 lg:pt-40', 'pb-21.25 lg:pb-40'],
  // Live's 90/160px: What We Do's "Why Us".
  '90/160': ['pt-22.5 lg:pt-40', 'pb-22.5 lg:pb-40'],
  // The top of a page hero under the header: live's 200px less its header (73/103px).
  '127/97': ['pt-31.75 lg:pt-23.25 xl:pt-24.25', 'pb-31.75 lg:pb-24.25'],
  // The same for live's 239px heroes (a listing's, Culture's, a Service's,
  // Contact's). A listing's and Culture's foot is 60/130.
  '166/136': ['pt-41.5 lg:pt-33 xl:pt-34', 'pb-41.5 lg:pb-34'],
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
