// Every Insight's address and title, read from its Markdown file, for the
// site search tests (#13).
import { readFileSync } from 'node:fs';
import { contentFiles } from '../src/lib/content-addresses';

function title(file: URL): string {
  const line = readFileSync(file, 'utf8').match(/^title:\s*(.+)$/m)![1].trim();
  return line.startsWith('"') ? JSON.parse(line) : line;
}

export const insights = [...contentFiles('blog', 'case-studies', 'podcasts', 'webinars', 'reports')].map(([href, file]) => ({ href, title: title(file) }));
