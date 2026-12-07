// The names of the vertical padding steps a Band or a content Section can
// take, each named by its role (where it is used). The classes for each are
// in src/components/lib/layout.ts, which must cover exactly these names;
// content files (src/content/page-schemas.ts) read the names from here, so the
// schema does not depend on the component layer.
export const spaceSteps = [
  'none',
  'map',
  'strip',
  'slim',
  'short',
  'gutter',
  'hero-foot',
  'article',
  'intro-top',
  'intro',
  'partners',
  'indigo',
  'section',
  'feature',
  'listing',
  'pillars',
  'wide',
  'insight-hero',
  'role-hero',
  'cta',
  'why-us',
  'hero',
  'hero-tall',
] as const;

export type Space = (typeof spaceSteps)[number];
