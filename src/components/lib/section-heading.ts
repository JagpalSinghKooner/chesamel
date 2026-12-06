// The gap between a SectionHeading's heading and the text under it, as live's
// (tickets 89 and 297). See SectionHeading.astro for where each is used.
export const textGaps = {
  normal: 'mt-4',
  wide: 'mt-7.5',
  section: 'mt-section-text',
  join: 'mt-join-text',
  listing: 'mt-6',
  flush: 'mt-0',
  // Our Team's intro, 5vw under the heading below 1024px (ticket 483).
  intro: 'mt-intro-text lg:mt-4',
} as const;

export type TextGap = keyof typeof textGaps;
