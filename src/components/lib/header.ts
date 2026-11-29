// The header's height, in the one place everything that depends on it reads
// (#43, #13): its row is 72px, 102px from 1024px, with a 1px rule under it
// (73px and 103px in all). Written out in full so Tailwind sees the classes.

// The header's row (Header).
export const headerRow = 'min-h-18 lg:min-h-25.5';

// Fixed just under the header and its rule (the search panel).
export const underHeader = 'top-18.25 lg:top-25.75';

// The page's scroll padding: focused and scrolled-to elements stop 15px clear
// of the header (Base.astro).
export const clearOfHeader = 'scroll-pt-22 lg:scroll-pt-31';
