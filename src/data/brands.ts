// The Chesamel Group brands, shown as "Our Group Brands" on Who We Are, What
// We Do and Our Network, and as "Elevate your business" on Pillar pages.
// Live gives some pages their own Modern link and lines (#1108): `brandsFor()`
// picks a page's set, copied from live page by page; every other page shows
// `brands`.
export interface Brand {
  name: string;
  summary: string;
  href: string;
  image: string;
  logo: string;
}

const modern = {
  name: 'Modern',
  image: '/wp-content/uploads/2025/06/Untitled-design-3.png',
  logo: '/wp-content/uploads/2025/06/Modern-brand-black-1-scaled.png',
};
const sybarite = {
  name: 'The Sybarite',
  href: 'https://thesybarite.co/',
  image: '/wp-content/uploads/2024/12/Untitled-design-2024-12-11T145910.741.png',
  logo: '/wp-content/uploads/2024/10/the-sybarite.svg',
};
const discoverWork = {
  name: 'Discover Work',
  href: 'https://discoverwork.io/',
  image: '/wp-content/uploads/2025/07/DW.png',
  logo: '/wp-content/uploads/2025/07/Landing-Page-Headers-1.png',
};

const modernLine = 'A dedicated in-house creative studio that playfully challenges tradition.';
const sybariteLine = 'A luxury experience, lifestyle and media company, providing high-end experiences and inspiring content.';
const discoverWorkLine = 'A values-driven recruitment platform that connects candidates and employers through shared purpose and cultural fit.';

// Every page without its own set below (the Pillar pages and the style guide).
export const brands: Brand[] = [
  { ...modern, summary: modernLine, href: 'https://www.moderncreative.studio/' },
  { ...sybarite, summary: sybariteLine },
  { ...discoverWork, summary: discoverWorkLine },
];

// Who We Are and Our Network, as live's. Live's Our Network line for Discover
// Work starts "values-driven" with no "A"; ours keeps the "A" (a live typo,
// docs/changes-from-live.md).
const network: Brand[] = [
  { ...modern, summary: modernLine, href: 'https://modernworldwide.co/' },
  { ...sybarite, summary: sybariteLine },
  { ...discoverWork, summary: discoverWorkLine },
];

const byPage: Record<string, Brand[]> = {
  '/who-we-are/': network,
  '/who-we-are/network/': network,
  '/what-we-do/': [
    {
      ...modern,
      summary: 'A creative studio combining insight, ideation, production, media activation, and project management to deliver clear, high-quality work.',
      href: 'https://www.moderncreative.studio/',
    },
    {
      ...sybarite,
      summary: 'A luxury experience, lifestyle, and media company delivering curated experiences, premium content, and strategic communications.',
    },
    {
      ...discoverWork,
      summary: 'A values-driven recruitment platform connecting candidates and employers through shared purpose and stronger cultural fit.',
    },
  ],
};

/** The brands a page shows, by its path (with or without the trailing slash). */
export function brandsFor(path: string): Brand[] {
  const key = path.endsWith('/') ? path : `${path}/`;
  return byPage[key] ?? brands;
}
