// Shared by the Heading atom and every Component that draws a heading.

// The HTML heading level: h1 to h6. It follows the page's heading order, so a
// Component that can sit at different depths takes it as a prop.
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

// The level under `level`, for the headings inside a Component (a card's
// title under its Section's heading).
export const below = (level: HeadingLevel): HeadingLevel => Math.min(level + 1, 6) as HeadingLevel;

// The type styles a heading (or any text) can wear, as Heading's `look`, from
// the type hierarchy on page 14 of the guidelines: Tailwind's own classes
// only, each size the standard step nearest live's (ADR-0015). Written out in
// full so Tailwind sees the classes. Pass more classes after one (a colour,
// another size) and `cn` lets them replace the look's own.
export const looks = {
  // Live's hero h1, 48.25px on phones and 82px from lg, weight 600.
  'heading-1': 'text-5xl leading-none font-semibold text-heading lg:text-7xl',
  // Live's h2, 44.58px on phones and 52px from lg.
  'heading-2': 'text-5xl leading-none font-medium text-heading',
  // Live's h3, 30px.
  'heading-3': 'text-3xl leading-none font-medium text-heading',
  subheading: 'font-subheading text-xl leading-normal font-normal text-emphasis',
  body: 'text-base leading-normal font-normal text-body',
  // "Optical kerning 40" in the guidelines is 40/1000 em of tracking.
  tag: 'text-sm leading-normal font-semibold tracking-wider uppercase text-body',
  caption: 'text-sm leading-normal font-normal text-body',
  // The subtle role is allowed here: the text is large enough to pass AA.
  large: 'text-2xl leading-normal font-normal text-subtle',
} as const;
export type HeadingLook = keyof typeof looks;

// Heading looks used in more than one place, as on live. Pass one as
// Heading's `class`, with no `look`.

// The title of a Page, Pillar or Service hero and a listing's hero.
// Live's 82px, 48.25px on phones: Heading 1's own sizes.
export const heroTitle = looks['heading-1'];
// The title of an Insight's own page: a Blog Post, Podcast, Webinar, Report or
// Case Study. Live's 51.84px, 33.45px on phones.
export const insightTitle = 'text-4xl leading-none font-semibold text-heading lg:text-5xl';
// An open role's title: live's 52px from lg (44.58px on phones), Heading 2's
// size at an h1's weight. On phones one step under Heading 2, as an Insight's
// title, so "Programme" fits beside the rings at 390px (the Project Manager
// on #752).
export const roleTitle = 'text-4xl leading-none font-semibold text-role-title md:text-5xl';
// Heading 3 at 20px: the heading of a card or a step.
export const heading3Small = 'text-xl leading-none font-medium text-heading';
// Heading 3 at 24px: the heading of a panel, a tab or a Podcast episode.
export const heading3Large = 'text-2xl leading-none font-medium text-heading';
// A "/ industry served" line in a detail page's side column (SidebarColumns):
// live's 18.15px/27.22px on phones, 20px/30px from lg, in its own colour role
// (ticket 383).
export const sidebarHeading = 'text-lg leading-normal font-medium text-sidebar-heading lg:text-xl';
// The semibold title of a Blog Post or Case Study card.
export const cardTitleSemibold = 'text-xl leading-tight font-semibold text-heading';

// A heading's words marked *like this* in content stand out in Indigo, as
// live's "We work as a *Community.*": the text split into plain and marked parts.
export const markedParts = (text: string) => text.split(/\*([^*]+)\*/).map((part, i) => ({ part, marked: i % 2 === 1 })).filter(({ part }) => part);
