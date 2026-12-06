// Reading Blog Posts for pages: newest first, with their address and the
// details a card shows.

import { getCollection, type CollectionEntry } from 'astro:content';
import type { PillarSlug, IndustrySlug } from '../data/taxonomy';
import { newestFirst } from './shared';

export type BlogPost = CollectionEntry<'blog'>;

export interface BlogPostSummary {
  title: string;
  address: string;
  date: Date;
  minutes: number;
  // The hero image, which the card shows across its foot.
  image?: { src: string; alt: string };
  pillars: PillarSlug[];
  industries: IndustrySlug[];
}

// The file path under src/content/blog/ is the address.
export const addressOf = (post: BlogPost) => `/${post.id}/`;

// A post of WordPress's former `news` type, filed under src/content/blog/news/
// and served at /news/<slug>/. Live's share bar calls it a "News Post" (#44).
export const isNewsPost = (post: BlogPost) => post.id.startsWith('news/');

// Reading time, as the live site works it out (#42): whole minutes at 225
// words a minute, rounded down, and never under 1. It ignores the Yoast
// reading-time field. The one place this is worked out: the Blog Post card
// and the Blog Post page both call it.
const WORDS_PER_MINUTE = 225;

export function readingMinutes(markdown: string): number {
  const words = markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .split(/\s+/)
    .filter((w) => /\w/.test(w)).length;
  return Math.max(1, Math.floor(words / WORDS_PER_MINUTE));
}

export function summarisePost(post: BlogPost): BlogPostSummary {
  return {
    title: post.data.title,
    address: addressOf(post),
    date: post.data.date,
    minutes: readingMinutes(post.body ?? ''),
    image: post.data.hero,
    pillars: post.data.pillars,
    industries: post.data.industries,
  };
}

export async function getBlogPosts(): Promise<BlogPost[]> {
  const posts = await getCollection('blog');
  return posts.sort(newestFirst);
}

// The former `news` posts live's Blog listing also lists (#336): live serves
// each at a root address too, which ours 301s to /news/… (#71). Live's Blog
// listing leaves out the other 8, which only its News listing shows.
const ON_LIVES_BLOG_LISTING = new Set([
  'news/augmented-reality-bridging-imagination-with-the-everyday',
  'news/closing-the-steam-skills-gap-in-the-workplace',
  'news/mental-health-in-the-workplace',
]);

// Whether the Blog listing at /insights/blog/ lists the post, as live's does.
export const onBlogListing = (post: BlogPost) => !isNewsPost(post) || ON_LIVES_BLOG_LISTING.has(post.id);

// The Blog listing's posts (#336), newest first: live's 191, less the
// duplicate removed on #54.
export async function getBlogListingPosts(): Promise<BlogPost[]> {
  return (await getBlogPosts()).filter(onBlogListing);
}

// "Our Related Blog Posts" (#44): the newest `count` Blog Posts site-wide,
// leaving out the page's own and, as live, the former `news` posts
// (isNewsPost). No Pillar matching, as settled in #44.
export async function latestBlogPosts(except?: BlogPost, count = 3): Promise<BlogPostSummary[]> {
  return (await getBlogPosts())
    .filter((post) => post.id !== except?.id && !isNewsPost(post))
    .slice(0, count)
    .map(summarisePost);
}
