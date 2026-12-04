// The header's height, in the one place everything that depends on it reads
// (#43, #13): its row is 72px, 106px from 1024px and 102px from 1280px, with
// a 1px rule under it (73px, 107px and 103px in all). Live's header is 107px
// from 1024px to 1247px (ticket 381, `measure.mjs --widths=1024,1248,1280
// /what-we-do/` printed `h 107`, `h 107`, `h 103`); its 1248px change happens
// at xl (R4). Written out in full so Tailwind sees the classes.

// The header's row (Header).
export const headerRow = 'min-h-18 lg:min-h-26.5 xl:min-h-25.5';

// Fixed just under the header and its rule (the search panel).
export const underHeader = 'top-18.25 lg:top-26.75 xl:top-25.75';

// The page's scroll padding: focused and scrolled-to elements stop 15px clear
// of the header (Base.astro).
export const clearOfHeader = 'scroll-pt-22 lg:scroll-pt-32 xl:scroll-pt-31';
