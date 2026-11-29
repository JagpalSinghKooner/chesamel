// Which of live's three header looks each page wears (#43). Base.astro asks
// here, by the page's address, so the choice sits in one place.
//   home   the homepage: see-through dark over the hero, white on hover
//   white  always white
//   dark   starts Black and turns white once the breadcrumb reaches it
export type HeaderVariant = 'home' | 'white' | 'dark';

// Pages whose header is always white on live.
const whitePages = ['/404/', '/contact/', '/industries/', '/acceptable-use-policy/', '/modern-slavery-statement/', '/systango-partnership/'];
// And every page under these: each Pillar and Service, and News's pages.
const whiteSections = ['/services/', '/insights/blog/'];

export function headerVariant(path: string): HeaderVariant {
  const page = path.replace(/(\.html|\/)?$/, '/');
  if (page === '/') return 'home';
  return whitePages.includes(page) || whiteSections.some((section) => page.startsWith(section)) ? 'white' : 'dark';
}
