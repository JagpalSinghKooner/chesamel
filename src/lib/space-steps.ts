// The names of the vertical padding steps a Band or a content Section can
// take, each its size in px on phones and then from 1024px ("70/110"), or one
// size for both ("60"). The classes for each are in
// src/components/lib/layout.ts, which must cover exactly these names; content
// files (src/content/page-schemas.ts) read the names from here, so the schema
// does not depend on the component layer.
export const spaceSteps = [
  '0',
  '16',
  '40',
  '48',
  '56',
  '60',
  '20/48',
  '20/64',
  '32/104',
  '42/85',
  '46/105',
  '52/168',
  '55/70',
  '60/117',
  '60/130',
  '64/80',
  '126',
  '128',
  '70/110',
  '80/150',
  '86/173',
  '99/181',
  '85/160',
  '90/160',
  '127/97',
  '166/136',
] as const;

export type Space = (typeof spaceSteps)[number];
