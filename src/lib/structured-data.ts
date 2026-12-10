// JSON-LD for search engines and AI assistants (#54): one function per
// schema.org node a page's @graph can hold. Each returns a plain object; the
// Seo Component joins them into the page's single @graph. The Organization
// and WebSite carry fixed @ids, so every other node points at them instead of
// repeating them.

import type { CollectionEntry } from 'astro:content';
import { socialLinks } from '../data/site';
import { siteName, logo, locale, podcastSeries } from '../data/seo';
import type { Trail } from '../components/lib/trails';
import { absolute, type ShareImage } from './share-image';

export type Node = Record<string, unknown>;
type Office = CollectionEntry<'offices'>;
type TeamMember = CollectionEntry<'team'>;
type Job = NonNullable<CollectionEntry<'pages'>['data']['job']>;

const organizationId = { '@id': `${absolute('/')}#organization` };
const websiteId = { '@id': `${absolute('/')}#website` };
const webPageId = (url: string) => ({ '@id': `${url}#webpage` });
const breadcrumbId = (url: string) => ({ '@id': `${url}#breadcrumb` });

const imageObject = (image: ShareImage): Node => ({ '@type': 'ImageObject', url: image.url, width: image.width, height: image.height });

// The office's address lines, less the ones that only repeat its city,
// country or postcode, which have fields of their own. A line's trailing
// comma, kept on the card as live's (#1142), is dropped here.
function postalAddress(office: Office): Node {
  const { address, city, country, countryCode, postalCode, phone } = office.data;
  const repeats = (line: string) => [city, country].some((name) => line.toLowerCase() === name.toLowerCase()) || (!!postalCode && line.includes(postalCode));
  return {
    '@type': 'PostalAddress',
    streetAddress: address
      .map((line) => line.replace(/\s*,\s*$/, ''))
      .filter((line) => !repeats(line))
      .join(', '),
    addressLocality: city,
    ...(postalCode && { postalCode }),
    addressCountry: countryCode,
    ...(phone && { telephone: phone }),
  };
}

export const organization = (offices: Office[]): Node => ({
  '@type': 'Organization',
  ...organizationId,
  name: siteName,
  url: absolute('/'),
  logo: imageObject({ url: absolute(logo.src), width: logo.width, height: logo.height }),
  sameAs: socialLinks.map((link) => link.href),
  address: offices.map(postalAddress),
});

export const website = (): Node => ({
  '@type': 'WebSite',
  ...websiteId,
  name: siteName,
  url: absolute('/'),
  inLanguage: locale.lang,
  publisher: organizationId,
});

export const webPage = (page: { url: string; title: string; description: string; image: ShareImage; hasBreadcrumb: boolean }): Node => ({
  '@type': 'WebPage',
  ...webPageId(page.url),
  url: page.url,
  name: page.title,
  description: page.description,
  isPartOf: websiteId,
  inLanguage: locale.lang,
  primaryImageOfPage: imageObject(page.image),
  ...(page.hasBreadcrumb && { breadcrumb: breadcrumbId(page.url) }),
});

// The trail the page's Breadcrumb Component shows. A step without a link is
// the page itself.
export const breadcrumbList = (trail: Trail, url: string): Node => ({
  '@type': 'BreadcrumbList',
  ...breadcrumbId(url),
  itemListElement: trail.map((step, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: step.label,
    item: step.href ? absolute(step.href) : url,
  })),
});

// What every Insight's node is made from. `url` and `image` are the page's
// canonical address and share image, as Seo resolved them.
export interface Story {
  url: string;
  headline: string;
  description: string;
  date: Date;
  image: ShareImage;
}

// A Blog Post (BlogPosting), a News Post under /news/ (NewsArticle, #71), or
// a Case Study or Report (Article). The content holds one date, so it is both
// the published and the modified date. No author until bylines are settled (#7).
export const article = (type: 'BlogPosting' | 'NewsArticle' | 'Article', story: Story): Node => ({
  '@type': type,
  headline: story.headline,
  description: story.description,
  url: story.url,
  mainEntityOfPage: webPageId(story.url),
  image: imageObject(story.image),
  datePublished: story.date.toISOString(),
  dateModified: story.date.toISOString(),
  inLanguage: locale.lang,
  publisher: organizationId,
});

export const podcastEpisode = (episode: Story & { listen: string[] }): Node => ({
  '@type': 'PodcastEpisode',
  name: episode.headline,
  description: episode.description,
  url: episode.url,
  datePublished: episode.date.toISOString(),
  image: imageObject(episode.image),
  sameAs: episode.listen,
  partOfSeries: { '@type': 'PodcastSeries', name: podcastSeries.name, url: absolute(podcastSeries.href) },
  publisher: organizationId,
});

// A Webinar's recording on YouTube, with its own poster or YouTube's.
export const videoObject = (video: Story & { youtubeId: string; poster?: string }): Node => ({
  '@type': 'VideoObject',
  name: video.headline,
  description: video.description,
  uploadDate: video.date.toISOString(),
  thumbnailUrl: video.poster ? absolute(video.poster) : `https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg`,
  embedUrl: `https://www.youtube.com/embed/${video.youtubeId}`,
  publisher: organizationId,
});

export const service = (offering: { url: string; name: string; description: string }): Node => ({
  '@type': 'Service',
  name: offering.name,
  description: offering.description,
  url: offering.url,
  provider: organizationId,
});

export const person = (member: TeamMember): Node => ({
  '@type': 'Person',
  name: member.data.name,
  jobTitle: member.data.role,
  image: absolute(member.data.photo.src),
  worksFor: organizationId,
  ...(member.data.linkedin && { sameAs: [member.data.linkedin] }),
});

interface Role {
  url: string;
  title: string;
  // The full advert, as HTML.
  description: string;
  posted: Date;
  job: Job;
}

// Where the role is: for a remote role, the countries applicants may live in
// (none named, none listed); otherwise its office's address, or its city.
function jobPlace(job: Job, offices: Office[]): Node {
  if (job.remote) {
    return {
      jobLocationType: 'TELECOMMUTE',
      ...(job.countries.length > 0 && { applicantLocationRequirements: job.countries.map((code) => ({ '@type': 'Country', name: code })) }),
    };
  }
  const office = job.city && offices.find((o) => o.data.city.toLowerCase() === job.city!.toLowerCase());
  const address = office
    ? postalAddress(office)
    : { '@type': 'PostalAddress', ...(job.city && { addressLocality: job.city }), ...(job.countries[0] && { addressCountry: job.countries[0] }) };
  return { jobLocation: { '@type': 'Place', address } };
}

export const jobPosting = (role: Role, offices: Office[]): Node => ({
  '@type': 'JobPosting',
  title: role.title,
  description: role.description,
  url: role.url,
  datePosted: role.posted.toISOString(),
  // Every role is Chesamel's own (`employer: Chesamel Group`).
  hiringOrganization: organizationId,
  employmentType: role.job.employmentType,
  ...jobPlace(role.job, offices),
});

// The page's @graph.
export const graph = (nodes: Node[]) => ({ '@context': 'https://schema.org', '@graph': nodes });
