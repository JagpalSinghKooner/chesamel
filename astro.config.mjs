// @ts-check
import { defineConfig, envField } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import tailwindcss from '@tailwindcss/vite';
import { isNoindex } from './src/noindex.mjs';
import { headingLevels } from './src/lib/heading-levels.ts';
import { markdownPhotos, markdownPhotoSizes } from './src/lib/markdown-photos.ts';
import { searchIndex } from './src/search-index.mjs';

export default defineConfig({
  site: 'https://chesamel.com',
  integrations: [
    sitemap({
      filter: (page) => !isNoindex(new URL(page).pathname),
    }),
    // Site search (#13): Pagefind indexes the built pages.
    searchIndex(),
  ],
  markdown: {
    // Sätteri is Astro's own Markdown processor; this adds one step to it.
    // @astrojs/markdown-satteri and satteri are declared in package.json only
    // because this file and the step import them: on an Astro upgrade, move
    // their ranges to the ones the new astro depends on.
    // Every Markdown body gets an outline below its page's h1 (#58), and its
    // photos from live's uploads go through astro:assets as resized WebPs
    // with srcset and sizes, as servePhoto() does for Components (#888).
    processor: satteri({ mdastPlugins: [markdownPhotos], hastPlugins: [headingLevels, markdownPhotoSizes] }),
  },
  env: {
    schema: {
      // Cloudflare Web Analytics (#12). Set in the Cloudflare Pages project's
      // environment variables; when unset, no beacon is rendered.
      CLOUDFLARE_WEB_ANALYTICS_TOKEN: envField.string({ context: 'server', access: 'public', optional: true }),
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
