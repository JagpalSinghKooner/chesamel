// The Seo every Insight page shares (#54): a Blog Post, Case Study, Podcast,
// Webinar or Report. Its breadcrumb runs Home / Insights / its listing; its
// JSON-LD is one node (a BlogPosting, an Article…) built from the canonical
// address and share image Seo resolves.

import type { CollectionEntry } from 'astro:content';
import { insightsTrail, type Trail } from '../components/lib/trails';
import { entryMeta, type SeoProps } from './seo';
import type { Node, Story } from './structured-data';

type Insight = CollectionEntry<'blog' | 'caseStudies' | 'podcasts' | 'webinars' | 'reports'>;

// `steps` follow Home / Insights; `describe` returns the page's node, or
// nothing (a Webinar without a recording).
export function insightSeo(entry: Insight, steps: Trail, describe: (story: Story) => Node | undefined): { trail: Trail; seo: SeoProps } {
  const meta = entryMeta(entry);
  const trail = insightsTrail(...steps);
  const schema = ({ url, image }: Pick<Story, 'url' | 'image'>) => {
    const node = describe({ url, image, headline: entry.data.title, description: meta.description, date: entry.data.date });
    return node ? [node] : [];
  };
  return { trail, seo: { ...meta, type: 'article', breadcrumb: trail, schema } };
}
