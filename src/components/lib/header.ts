// The header's height, in the one place everything that depends on it reads
// (#43, #13): its row and the offsets below are on Tailwind's steps nearest
// live's (ADR-0015), with a 1px rule under the row. Live's header is 107px
// from 1024px to 1247px (ticket 381, `measure.mjs --widths=1024,1248,1280
// /what-we-do/` printed `h 107`, `h 107`, `h 103`); its 1248px change happens
// at xl (R4). Written out in full so Tailwind sees the classes.

// The header's row (Header).
export const headerRow = 'min-h-20 lg:min-h-28 xl:min-h-24';

// From lg the header's row and its mega panel's inner sit in live's
// `alignwide` box: 5% of the window either side up to 64px, and never wider
// than 1280px (ticket 764: `measure.mjs --widths=1440,1024 /what-we-do/`
// printed `navigation-inner … x 51 w 922` and `child-menu-inner … x 51 w 922`
// at 1024px, `x 80 w 1280` for both at 1440px; ticket 599's record gave x 62,
// 64 and 64 at 1248, 1280 and 1366px). Here on Tailwind's steps nearest it
// (ADR-0015): 48px from lg, 64px from xl, the 1280px cap from the screen-xl
// width. Below lg the site's own gutters stay. `headerGutter` goes on the
// full-width box, `headerInner` on the box inside it.
export const headerGutter = 'lg:max-w-none lg:px-12 xl:px-16';
export const headerInner = 'lg:mx-auto lg:w-full lg:max-w-screen-xl';

// Fixed just under the header and its rule (the search panel): the row's
// height, then the rule's 1px.
export const underHeader = 'top-20 mt-px lg:top-28 xl:top-24';

// The page's scroll padding: focused and scrolled-to elements stop clear of
// the header (Base.astro).
export const clearOfHeader = 'scroll-pt-24 lg:scroll-pt-32';
