// Reading Podcasts, Webinars and Reports for pages: newest first, each with
// its address, /<collection>/<file name>/.

import { getCollection, type CollectionEntry } from 'astro:content';
import { newestFirst } from './shared';

export type InsightCollection = 'podcasts' | 'webinars' | 'reports';
export type Podcast = CollectionEntry<'podcasts'>;
export type Webinar = CollectionEntry<'webinars'>;
export type Report = CollectionEntry<'reports'>;

export const addressOf = (item: { collection: InsightCollection; id: string }) => `/${item.collection}/${item.id}/`;

export async function getNewest<C extends InsightCollection>(collection: C): Promise<CollectionEntry<C>[]> {
  const items = (await getCollection(collection)) as CollectionEntry<C>[];
  return items.sort(newestFirst);
}

// A Webinar's YouTube recording: its `video`, or the player in its body.
export const recordingOf = (webinar: Webinar) => webinar.data.video ?? webinar.body?.match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})/)?.[1];

// A Markdown body as plain text on one line.
const plainText = (markdown: string) =>
  markdown
    .replace(/<[^>]+>/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

// The first `max` characters of a Markdown body as plain text, for cards.
export function excerpt(markdown: string, max = 220): string {
  const text = plainText(markdown);
  return text.length <= max ? text : text.slice(0, text.lastIndexOf(' ', max)) + '…';
}

// The first `words` words of a Markdown body as plain text, then "…" when
// there are more, as WordPress's excerpt (55 words): an open role's "/ about
// the job" (ticket 385).
export function excerptWords(markdown: string, words = 55): string {
  const all = plainText(markdown).split(' ').filter(Boolean);
  return all.length <= words ? all.join(' ') : all.slice(0, words).join(' ') + '…';
}

// A Markdown body as plain text split for "Read more" (#44): the opening
// sentences up to about `max` characters, and the rest (empty when the
// opening is all there is). Cut between sentences, so each part reads whole.
export function readMore(markdown: string, max = 150): { opening: string; rest: string } {
  const sentences = plainText(markdown).match(/[^.!?]+[.!?]+["”’)]*\s*|[^.!?]+$/g) ?? [];
  let opening = '';
  let i = 0;
  while (i < sentences.length && (opening === '' || opening.length + sentences[i].length <= max)) opening += sentences[i++];
  return { opening: opening.trim(), rest: sentences.slice(i).join('').trim() };
}
