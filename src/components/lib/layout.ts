// Shared by the Band and Container atoms: the vertical spacing and widths of
// a page's sections.

// Vertical padding steps, phone then from 1024px. These are the eight the
// site used before #53, kept so nothing moved. Live's own section paddings
// differ; moving to them is #43's job.
export const spaces = {
  none: '',
  // 40px: the client logo strip.
  xs: 'py-10',
  // 48px: a slim band, such as "Listen to Chesamel Unplugged".
  sm: 'py-12',
  // 56px: the stats strip.
  md: 'py-14',
  // 56px, 72px from 1024px: the newsletter band.
  lg: 'py-14 lg:py-18',
  // 64px, then 80px: listings and an Insight's own page.
  xl: 'py-16 lg:py-20',
  // 80px, then 112px: a content Section. The default.
  '2xl': 'py-20 lg:py-28',
  // 80px, then 128px: a page's hero.
  '3xl': 'py-20 lg:py-32',
  // 96px, then 128px: the call-to-action band.
  '4xl': 'py-24 lg:py-32',
} as const;
export type Space = keyof typeof spaces;

// Band backgrounds, theme roles (ADR-0006). light shows the page through.
export const tones = {
  light: '',
  muted: 'bg-surface',
  dark: 'bg-band-dark',
  indigo: 'bg-band-indigo',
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
export const bandToneOf = { light: 'light', surface: 'muted', dark: 'dark' } as const satisfies Record<string, BandTone>;
