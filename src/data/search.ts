// Which pages site search finds (#13). Base.astro marks a page's <main> for
// the index (`data-pagefind-body`) when `inSearchIndex` says so; Pagefind
// leaves out every page without the mark.
//
// Out: the pages hidden from search engines (src/noindex.mjs), and the
// listings, whose main content is other items' titles and summaries: the
// Industries page and everything under /insights/ (the Insights hub, News,
// Our Work, Podcasts, Webinars and Reports, with every paged listing).
import { isNoindex } from '../noindex.mjs';

export function inSearchIndex(path: string): boolean {
  const page = path.endsWith('/') ? path : `${path}/`;
  return !isNoindex(page) && page !== '/industries/' && !page.startsWith('/insights/');
}
