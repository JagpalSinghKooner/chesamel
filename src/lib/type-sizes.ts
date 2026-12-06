// The type sizes named in src/styles/global.css (`--text-quote` gives the
// class text-quote, ADR-0008). Tailwind reads them from the CSS; `cn` needs
// them listed, or it takes text-quote for a colour and drops the real colour
// class beside it (or the other way round). tests/theme-parity.spec.ts checks
// this list matches global.css.
export const typeSizes = [
  'copy-phone',
  'hero-home',
  'hero',
  'hero-phone',
  'heading-2',
  'heading-2-phone',
  'quote',
  'quote-phone',
  'insight-title',
  'insight-title-phone',
  'meta-phone',
  'card-title',
  'card-title-phone',
  'small-phone',
  'form-error',
  'size-inherit',
  'mega-feature',
  'control-phone',
  'sort',
  'sort-option',
  'sidebar-copy',
  'sidebar-copy-phone',
  'heading-3-phone',
  'sidebar-title',
  'sidebar-title-phone',
  'nav-label',
  'header-control',
] as const;
