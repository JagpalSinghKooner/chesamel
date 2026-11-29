// The names of the vertical padding steps a Band or a content Section can
// take, each its size in px on phones and then from 1024px ("72/112"), or one
// size for both ("60"). The classes for each are in
// src/components/lib/layout.ts, which must cover exactly these names; content
// files (src/content/page-schemas.ts) read the names from here, so the schema
// does not depend on the component layer.
export const spaceSteps = [
  '0',
  '40',
  '48',
  '56',
  '60',
  '20/48',
  '20/64',
  '32/104',
  '44/84',
  '48/104',
  '52/168',
  '56/72',
  '60/116',
  '60/128',
  '64/80',
  '128',
  '72/112',
  '80/128',
  '80/152',
  '88/172',
  '84/160',
  '88/160',
  '128/96',
  '168/136',
] as const;

export type Space = (typeof spaceSteps)[number];
