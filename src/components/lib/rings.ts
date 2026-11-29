// Where BrandmarkRings sit in a hero, as on live: large, in the bottom
// corner on the end side, cut off by the hero's edge. The hero is a
// `layered` Band. Shared by the Page, listing and Case
// Study heroes.
export const heroRings = 'absolute -end-32 -bottom-48 -z-10 size-96 sm:size-136 lg:-end-16 lg:-bottom-56 lg:size-176';

// The bigger rings of an Insight's own hero (#44): 424px on phones and
// 920px at 1440px, as live measures them, cut off by the hero's end and
// foot. From 1024px their size and place are theme variables (global.css)
// that scale below 1440px, so the hero's text never sits on them.
export const insightRings =
  'absolute -end-73 -bottom-21 -z-10 size-106 lg:-end-insight-rings-out lg:-bottom-insight-rings-below lg:size-insight-rings';
