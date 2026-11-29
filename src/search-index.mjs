// Builds the site search index (#13) once Astro has written dist/. Pagefind
// reads every built page, keeps the part marked `data-pagefind-body` (the
// page's <main>, on the pages src/data/search.ts lets in) and writes the index
// and its search UI to dist/pagefind/, served with the site. No third-party
// search service. Plain .mjs so the Astro config can import it.
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import * as pagefind from 'pagefind';

// Left out of every page's text, so a result's excerpt is its content, not
// the breadcrumb or an Insight's top (its Pillar, date and reading time).
const excludeSelectors = ['[data-breadcrumb]', 'article > header'];

export const searchIndex = () => ({
  name: 'search-index',
  hooks: {
    'astro:build:done': async ({ dir, logger }) => {
      const site = fileURLToPath(dir);
      const { index, errors } = await pagefind.createIndex({ excludeSelectors });
      if (!index) throw new Error(`Pagefind: ${errors.join(', ')}`);
      const { page_count } = await index.addDirectory({ path: site });
      await index.writeFiles({ outputPath: join(site, 'pagefind') });
      await pagefind.close();
      logger.info(`Search index: ${page_count} pages`);
    },
  },
});
