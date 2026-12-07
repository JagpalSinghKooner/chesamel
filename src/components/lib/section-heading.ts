// Live's 2vw up to 40px under most stacked Section headings (ticket 297), for
// any text that sits there, on Tailwind's steps nearest live's at each
// breakpoint (ADR-0015): 8px on phones, 16px from 768px, 20px from 1024px,
// 24px from 1280px and 32px from 1536px.
export const sectionTextGap = 'mt-2 md:mt-4 lg:mt-5 xl:mt-6 2xl:mt-8';

// Live's 2vw up to 24px ("+ Join us"), the same way.
export const joinTextGap = 'mt-2 md:mt-4 lg:mt-5 xl:mt-6';

// Live's heading rows (ticket 483): heading, text and buttons 5vw apart, up
// to 48px: 20px on phones, 32px from 640px, 40px from 768px, 48px from 1024px.
export const headingRowGap = 'gap-5 sm:gap-8 md:gap-10 lg:gap-12';

// The gap between a SectionHeading's heading and the text under it, as live's
// (tickets 89 and 297). See SectionHeading.astro for where each is used.
export const textGaps = {
  normal: 'mt-4',
  wide: 'mt-8',
  section: sectionTextGap,
  join: joinTextGap,
  listing: 'mt-6',
  flush: 'mt-0',
  // Our Team's intro, live's 5vw under the heading below 1024px (ticket 483),
  // on Tailwind's nearest steps; from 1024px the `intro` layout's row gap
  // places it (ticket 562).
  intro: 'mt-5 sm:mt-8 md:mt-10 lg:mt-0',
} as const;

export type TextGap = keyof typeof textGaps;

// How a SectionHeading lays out its heading, text and buttons (stack, row or
// intro; see SectionHeading.astro).
export type HeadingLayout = 'stack' | 'row' | 'intro';
