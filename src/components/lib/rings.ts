// Where BrandmarkRings sit in a hero, as on live: large, in the bottom
// corner on the end side, cut off by the hero's edge. The hero is a
// `layered` Band. Shared by the Page, listing and Case
// Study heroes. Sizes past Tailwind's spacing steps take its width scale
// (`w-xl`, `w-2xl`), the rings' square shape keeping their height
// (ADR-0015).
export const heroRings = 'absolute -end-32 -bottom-48 -z-10 aspect-square w-sm sm:w-xl lg:-end-16 lg:-bottom-56 lg:w-2xl';

// The bigger rings of an Insight's own hero (#44): live's 424px on phones and
// 920px at 1440px, cut off by the hero's end and foot. From 1024px they grow
// with the window as live's (63.89vw up to 920px), here in Tailwind's steps
// nearest at each breakpoint; three fifths of them sit below the hero's foot
// (live's 544px of 920px), so the hero's text never sits on them. On phones
// the 448px step reaches a little further past the end and foot than live's
// 424px, so its visible corner stays where live's is.
export const insightRings =
  'absolute -end-80 -bottom-28 -z-10 aspect-square w-md lg:-end-28 lg:bottom-0 lg:w-2xl lg:translate-y-3/5 xl:w-3xl 2xl:-end-32 2xl:w-4xl';
