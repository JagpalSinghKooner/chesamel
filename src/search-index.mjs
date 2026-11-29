// Builds the site search index (#13) once Astro has written dist/. Pagefind
// reads every built page, keeps the part marked `data-pagefind-body` (the
// page's <main>, on the pages src/data/search.ts lets in) and writes the index
// and its search UI to dist/pagefind/, served with the site. No third-party
// search service. Plain .mjs so the Astro config can import it.
//
// Inside <main>, the parts that aren't the page's own content carry
// `data-pagefind-ignore` in their Component, so a page is found for what it
// says: the breadcrumb, Pillar labels, an Insight's date line, call-to-action
// buttons, label links, the closing call to action, the related-card sliders
// and the pause, play and number marks beside the content.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import * as pagefind from 'pagefind';

export const searchIndex = () => ({
  name: 'search-index',
  hooks: {
    'astro:build:done': async ({ dir, logger }) => {
      const site = fileURLToPath(dir);
      const outputPath = join(site, 'pagefind');
      const { index, errors } = await pagefind.createIndex();
      if (!index) throw new Error(`Pagefind: ${errors.join(', ')}`);
      await index.addDirectory({ path: site });
      await index.writeFiles({ outputPath });
      await pagefind.close();
      // addDirectory counts every file it reads; the entry file counts the
      // pages actually indexed.
      const { languages } = JSON.parse(await readFile(join(outputPath, 'pagefind-entry.json'), 'utf8'));
      const indexed = Object.values(languages).reduce((sum, language) => sum + language.page_count, 0);
      logger.info(`Search index: ${indexed} pages`);
    },
  },
});
