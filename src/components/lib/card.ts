// Classes every Chesamel card passes to Fulldev's Card (ADR-0005).
//
// Fulldev's card is a rounded, ringed, shadowed white panel with its own
// padding, gaps and small text. The brand card is a flat bordered box that
// keeps the text size and colour of where it sits, so those defaults are
// switched off here and each card sets its own border, background and padding.
// Its text takes the body's size and leading (global.css), Tailwind's own
// classes, as Tailwind has no class for an inherited size (ADR-0015).
export const bodyText = 'text-sm leading-normal lg:text-xl';
export const brandCard = `gap-0 overflow-visible bg-transparent py-0 ${bodyText} text-inherit shadow-none ring-0`;

// For CardContent: the card's own padding replaces Fulldev's spacing.
export const brandCardContent = 'gap-0';

// A card's image, filling its frame, that grows when the card (a `group`) is
// hovered or keyboard-focused. `zoomImage` is the Blog Post, Case Study and
// Report cards' (10%, not under reduced motion); `zoomImageSoft` the
// Industry and Webinar cards' slower 5%.
export const zoomImage =
  'size-full object-cover transition-transform duration-300 group-hover:scale-110 group-focus-visible:scale-110 motion-reduce:transition-none motion-reduce:group-hover:scale-100 motion-reduce:group-focus-visible:scale-100';
export const zoomImageSoft = 'size-full object-cover transition-transform duration-500 group-hover:scale-105 group-focus-visible:scale-105';

// A Report tile: filled with its Pillar's accent (live's own colour, the
// `-fill` role) under `on-pillar-fill` text, which passes AA where live's
// white doesn't (ADR-0008), with room for ReportFace. ReportCard and
// ReportCover set data-accent on it.
export const reportTile = 'group relative isolate flex h-full min-h-65 flex-col gap-11 overflow-hidden bg-pillar-fill pt-4 pe-4 pb-5.5 ps-7 text-on-pillar-fill';
// The Report's title on its tile: live's 22px, 20.15px on phones.
export const reportTitle = 'w-1/2 text-xl leading-tight font-medium text-on-pillar-fill lg:text-2xl';
