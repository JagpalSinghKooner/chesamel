// Every Insight's address and title, read from its Markdown file, for the
// site search tests (#13). The file's path under its collection is the address:
// Blog Posts sit at the site's root, the others under their collection's name.
import { readdirSync, readFileSync } from 'node:fs';

const collections = { blog: '', 'case-studies': 'case-studies/', podcasts: 'podcasts/', webinars: 'webinars/', reports: 'reports/' };

function title(file: URL): string {
  const line = readFileSync(file, 'utf8').match(/^title:\s*(.+)$/m)![1].trim();
  return line.startsWith('"') ? JSON.parse(line) : line;
}

export const insights = Object.entries(collections).flatMap(([collection, prefix]) => {
  const folder = new URL(`../src/content/${collection}/`, import.meta.url);
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.md'))
    .map((f) => ({ href: `/${prefix}${f.replace(/\.md$/, '')}/`, title: title(new URL(f, folder)) }));
});
