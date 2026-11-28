// Team Members and the open roles (WordPress `careers`).
//
// Team Members have no pages of their own (the live /team-members/* pages are
// empty shells outside the sitemap); the Our Team, Who We Are and Network
// pages show them. Each open role is a standard Page at /careers/<slug>/.

import { asWxr, decodeEntities, type WxrSource, type WxrItem } from './wxr.ts';
import { publishedOfType } from './insight-item.ts';
import { localiseUrls, toMarkdown } from './html.ts';
import { teamSlugs, type TeamSlug } from '../../src/data/taxonomy.ts';
import type { PageFile, TeamMemberFile } from '../../src/content/page-schemas.ts';

const slugOf = (link: string) => new URL(link).pathname.split('/').filter(Boolean).at(-1)!;
// File names come from the name: one live address is WordPress's "__trashed-6".
const slugify = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// A second person with the same name gets "-2", so neither file overwrites the other.
function unique(slug: string, taken: Set<string>) {
  let candidate = slug;
  for (let n = 2; taken.has(candidate); n++) candidate = `${slug}-${n}`;
  taken.add(candidate);
  return candidate;
}

const meta = (i: WxrItem, key: string) => decodeEntities(i.meta[key] ?? '').trim();

export interface ImportedMember {
  file: string;
  data: TeamMemberFile;
  body: string;
}

export function importTeamMembers(source: WxrSource) {
  const wxr = asWxr(source);
  const members: ImportedMember[] = [];
  const withoutPhoto: string[] = [];
  const taken = new Set<string>();
  for (const item of publishedOfType(wxr, 'team_members')) {
    const name = decodeEntities(item.title);
    const photo = wxr.byId.get(item.meta._thumbnail_id ?? '')?.attachmentUrl;
    // A card without a photo would show a gap; the live site shows none either.
    if (!photo) {
      withoutPhoto.push(name);
      continue;
    }
    const teams = item.categories.filter((c) => c.domain === 'teams' && (teamSlugs as readonly string[]).includes(c.slug)).map((c) => c.slug as TeamSlug);
    const linkedin = meta(item, 'team_member_linkedin').replace(/^(?=[a-z.]*linkedin\.com)/, 'https://');
    const email = meta(item, 'team_member_email');
    members.push({
      file: `src/content/team/${unique(slugify(name), taken)}.md`,
      data: {
        name,
        role: meta(item, 'team_member_role'),
        teams,
        order: item.menuOrder,
        photo: { src: localiseUrls(photo), alt: name },
        ...(linkedin && { linkedin }),
        ...(email && { email }),
      },
      body: toMarkdown(item.content),
    });
  }
  return { members, withoutPhoto, media: members.map((m) => `https://chesamel.com${m.data.photo.src}`) };
}

// An open role's terms for search engines (#54), read once here from the
// WordPress fields the hero shows: "Hybrid", "Full-Time", "London, UK".
const EMPLOYMENT_TYPES: Record<string, NonNullable<PageFile['job']>['employmentType']> = {
  'full-time': 'FULL_TIME',
  'part-time': 'PART_TIME',
  contract: 'CONTRACTOR',
  temporary: 'TEMPORARY',
  internship: 'INTERN',
};
const COUNTRY_CODES: Record<string, string> = { uk: 'GB', 'united kingdom': 'GB', usa: 'US', qatar: 'QA', 'saudi arabia': 'SA', ksa: 'SA', sweden: 'SE' };
// Regions name no country a search engine can place, so they are left out.
const REGIONS = ['emea', 'apac', 'europe', 'global', 'worldwide'];

export function jobOf(officeBased: string, employmentType: string, location: string): PageFile['job'] {
  const type = EMPLOYMENT_TYPES[employmentType.trim().toLowerCase()];
  if (!type) return undefined;
  const parts = location.split(/[,/]/).map((p) => p.trim()).filter(Boolean);
  const countries = parts.map((p) => COUNTRY_CODES[p.toLowerCase()]).filter((c): c is string => !!c);
  const city = parts.find((p) => !COUNTRY_CODES[p.toLowerCase()] && !REGIONS.includes(p.toLowerCase()));
  const remote = officeBased.trim().toLowerCase() === 'remote';
  return { employmentType: type, remote, ...(!remote && city && { city }), countries: [...new Set(countries)] };
}

export interface ImportedRole {
  address: string;
  file: string;
  data: PageFile;
  body: string;
}

// The role card (#42) shows the employer and the day the role was posted, as
// WordPress shows it, and Careers lists the newest first. `posted` is
// wp:post_date, the site's own wall-clock time, written as if it were UTC so
// the date shown never shifts with the time zone of the machine building it.
export function importCareers(source: WxrSource): ImportedRole[] {
  const wxr = asWxr(source);
  return publishedOfType(wxr, 'careers').map((item) => {
    const title = decodeEntities(item.title);
    const apply = meta(item, 'career_link');
    const employer = meta(item, 'career_employer');
    const posted = item.dateLocal && `${item.dateLocal.replace(' ', 'T')}Z`;
    const job = jobOf(meta(item, 'career_office_based'), meta(item, 'career_employment_type'), meta(item, 'career_location'));
    return {
      address: `/careers/${slugOf(item.link)}/`,
      file: `src/content/pages/careers/${slugOf(item.link)}.md`,
      data: {
        title,
        ...(employer && { employer }),
        ...(posted && { posted }),
        ...(job && { job }),
        hero: {
          title,
          details: ['career_office_based', 'career_employment_type', 'career_location'].map((k) => meta(item, k)).filter(Boolean),
          ...(apply && { links: [{ label: 'Apply for this role', href: apply }] }),
        },
      },
      body: toMarkdown(item.content),
    };
  });
}
