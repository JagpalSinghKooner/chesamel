// The header's height, in the one place everything that depends on it reads
// (#43, #13): its row and the offsets below are on Tailwind's steps nearest
// live's (ADR-0015), with a 1px rule under the row. Live's header is 107px
// from 1024px to 1247px (ticket 381, `measure.mjs --widths=1024,1248,1280
// /what-we-do/` printed `h 107`, `h 107`, `h 103`); its 1248px change happens
// at xl (R4). Written out in full so Tailwind sees the classes.

// The header's row (Header).
export const headerRow = 'min-h-20 lg:min-h-28 xl:min-h-24';

// Fixed just under the header and its rule (the search panel): the row's
// height, then the rule's 1px.
export const underHeader = 'top-20 mt-px lg:top-28 xl:top-24';

// The page's scroll padding: focused and scrolled-to elements stop clear of
// the header (Base.astro).
export const clearOfHeader = 'scroll-pt-24 lg:scroll-pt-32';
