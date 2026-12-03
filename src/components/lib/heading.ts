// Shared by the Heading atom and every Component that draws a heading.

// The HTML heading level: h1 to h6. It follows the page's heading order, so a
// Component that can sit at different depths takes it as a prop.
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

// The level under `level`, for the headings inside a Component (a card's
// title under its Section's heading).
export const below = (level: HeadingLevel): HeadingLevel => Math.min(level + 1, 6) as HeadingLevel;

// The type styles in src/styles/global.css that a heading can wear, as
// Heading's `look`. Written out in full so Tailwind sees the classes.
export const looks = {
  'heading-1': 'type-heading-1',
  'heading-2': 'type-heading-2',
  'heading-3': 'type-heading-3',
  subheading: 'type-subheading',
  body: 'type-body',
  tag: 'type-tag',
  caption: 'type-caption',
  large: 'type-large',
} as const;
export type HeadingLook = keyof typeof looks;

// Heading looks used in more than one place, as on live. Pass one as
// Heading's `class`, with no `look`.

// The title of a Page, Pillar or Service hero and a listing's hero.
// Live's 82px, 48.25px on phones: type-heading-1's own sizes.
export const heroTitle = 'type-heading-1';
// The title of an Insight's own page: a Blog Post, Podcast, Webinar, Report or
// Case Study. Live's 51.84px, 33.45px on phones.
export const insightTitle = 'type-heading-1 text-insight-title-phone lg:text-insight-title';
// The title of an open role's page, as live's: 52px, 44.58px on phones
// (type-heading-2's own sizes), semibold and black.
export const openRoleTitle = 'type-heading-2 font-semibold text-open-role-title';
// Heading 3 at 20px: the heading of a card or a step.
export const heading3Small = 'type-heading-3 text-xl';
// Heading 3 at 24px: the heading of a panel, a tab or a Podcast episode.
export const heading3Large = 'type-heading-3 text-2xl';
// A "/ industry served" line in a detail page's side column (SidebarColumns).
export const sidebarHeading = 'text-xl font-medium text-heading';
// The semibold title of a Blog Post or Case Study card.
export const cardTitleSemibold = 'text-xl leading-tight font-semibold text-heading';

// A heading's words marked *like this* in content stand out in Indigo, as
// live's "We work as a *Community.*": the text split into plain and marked parts.
export const markedParts = (text: string) => text.split(/\*([^*]+)\*/).map((part, i) => ({ part, marked: i % 2 === 1 })).filter(({ part }) => part);
