// What every Page, Pillar, Service, Team Member and Office file must hold. The
// build fails on any file that doesn't match, so a broken page never reaches
// the site.
//
// Pages, Pillars and Services are built from Sections: an ordered list in
// which each kind of Section is drawn by one Component (src/components/Sections.astro).
// A Content Editor reorders, adds or removes Sections; the look stays the
// Design System's.

import { z } from 'astro/zod';
import { pillarSlugs, teamSlugs } from '../data/taxonomy';
import { text, date, image, seo, countryCode } from './schema-parts';
import { spaceSteps, type Space } from '../components/lib/layout';

// A button. `tone` copies live where a Section's buttons differ from the
// usual (src/components/lib/button.ts, linkTones).
const link = z.object({ label: text, href: text, tone: z.enum(['cta', 'primary', 'dark', 'light', 'outline']).optional() });
const heading = { eyebrow: text.optional(), heading: text };

// Every Section may set its vertical padding, a step from
// src/components/lib/layout.ts: one for top and bottom ("72/112") or one each
// ({ top: "72/112", bottom: "60" }). Each kind of Section has its own default,
// live's usual for it; `space` matches a page where live differs (#43).
const step = z.enum(spaceSteps as [Space, ...Space[]]);
const space = { space: z.union([step, z.object({ top: step, bottom: step })]).optional() };
// A band's background, a Band tone (src/components/lib/layout.ts).
const bandTone = z.enum(['light', 'surface', 'dark', 'indigo']);

const sectionTypes = [
  // A heading with paragraphs and buttons, and optionally a photo filling
  // one half of the band (`imageSide`). Without a photo, `layout` places the
  // text: split (beside the heading), stacked (under it) or row (a column per
  // paragraph). IntroSection.astro shows each.
  z.object({
    ...space,
    type: z.literal('intro'),
    ...heading,
    paragraphs: z.array(text).default([]),
    image: image.optional(),
    imageSide: z.enum(['start', 'end']).default('end'),
    links: z.array(link).default([]),
    tone: bandTone.default('light'),
    layout: z.enum(['split', 'stacked', 'row']).default('split'),
  }),
  // Big numbers: "150+ / People".
  z.object({ ...space, type: z.literal('stats'), items: z.array(z.object({ value: text, label: text })).min(1) }),
  // A grid of cards: approach steps, capabilities, benefits, partners.
  // `layout: slider` shows them one or more at a time in a slider instead.
  z.object({
    ...space,
    type: z.literal('cards'),
    ...heading,
    text: text.optional(),
    image: image.optional(),
    tone: z.enum(['light', 'surface', 'dark']).default('light'),
    layout: z.enum(['grid', 'slider']).default('grid'),
    items: z.array(z.object({ heading: text, text: text.optional(), image: image.optional(), href: text.optional() })).min(1),
  }),
  // A heading with a list of points: a Pillar's "How we work", with its
  // closing note as a pull-quote and `link` as the note's button; or, with an
  // image, What We Do's Exploratory Assessment, the list under `listLabel`.
  z.object({
    ...space,
    type: z.literal('points'),
    ...heading,
    paragraphs: z.array(text).default([]),
    items: z.array(text).min(1),
    listLabel: text.optional(),
    note: text.optional(),
    link: link.optional(),
    image: image.optional(),
  }),
  // Buttons that switch between panels: What We Do's four Pillars.
  z.object({
    ...space,
    type: z.literal('tabs'),
    ...heading,
    paragraphs: z.array(text).default([]),
    items: z.array(z.object({ title: text, paragraphs: z.array(text).min(1), listLabel: text.optional(), list: z.array(text).default([]), href: text.optional() })).min(1),
  }),
  // A Pillar's own delivery models, or, without items, the shared three.
  z.object({ ...space, type: z.literal('deliveryModels'), ...heading, text: text.optional(), items: z.array(z.object({ heading: text, text, image: image.optional() })).optional() }),
  // The Group brands: a heading band (`tone`; its text and buttons beside the
  // heading), then a card per brand across the page.
  z.object({ ...space, type: z.literal('brands'), ...heading, text: text.optional(), links: z.array(link).default([]), tone: bandTone.default('dark') }),
  // Chosen Team Members, by file name.
  z.object({ ...space, type: z.literal('team'), heading: text.optional(), members: z.array(text).min(1) }),
  // Every Team Member, filtered by team.
  z.object({ ...space, type: z.literal('teamDirectory'), ...heading, text: text.optional() }),
  // Case Studies and Insights sliders. `links` replaces their usual "View All"
  // and "Let's Talk" buttons where live's differ.
  z.object({ ...space, type: z.literal('caseStudies'), ...heading, text: text.optional(), pillar: z.enum(pillarSlugs).optional(), links: z.array(link).optional() }),
  z.object({ ...space, type: z.literal('insights'), ...heading, text: text.optional(), pillar: z.enum(pillarSlugs).optional(), links: z.array(link).optional() }),
  z.object({ ...space, type: z.literal('industries'), ...heading, text: text.optional() }),
  // The client logo strip: dark (live's darker strip, grey logos) or light.
  z.object({ ...space, type: z.literal('logos'), tone: z.enum(['dark', 'light']).default('dark') }),
  z.object({ ...space, type: z.literal('joinUs'), heading: text, text, links: z.array(link).min(1) }),
  z.object({ ...space, type: z.literal('newsletter'), eyebrow: text.optional(), heading: text.optional() }),
  z.object({ ...space, type: z.literal('offices'), ...heading, text: text.optional() }),
  // The open roles: every Page under /careers/.
  z.object({ ...space, type: z.literal('roles'), heading: text }),
  // The file's Markdown body, where it should sit among the Sections. A Page
  // without a body Section shows its body after the Sections.
  z.object({ ...space, type: z.literal('body') }),
  z.object({ ...space, type: z.literal('cta'), heading: text, text: text.optional() }),
] as const;

export const sectionSchema = z.discriminatedUnion('type', sectionTypes);
export type Section = z.infer<typeof sectionSchema>;

const hero = z.object({
  title: text,
  eyebrow: text.optional(),
  subtitle: text.optional(),
  paragraphs: z.array(text).default([]),
  // Short facts under the title, such as a role's "Hybrid", "Full-Time".
  details: z.array(text).default([]),
  links: z.array(link).default([]),
  // Its padding where live's differs from the usual (SectionsPage.astro).
  ...space,
});

const built = {
  title: text,
  ...seo,
  hero,
  sections: z.array(sectionSchema).default([]),
};

export const pageSchema = z.object({
  ...built,
  // An open role's employer and the day it was posted, for its card on
  // Careers (#42). Imported from WordPress's career_employer and post date.
  employer: text.optional(),
  posted: date.optional(),
  // An open role's terms, for search engines' job listings (#54). Imported
  // from WordPress's career_office_based, career_employment_type and
  // career_location; the hero's `details` show the same facts to readers.
  job: z
    .object({
      employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACTOR', 'TEMPORARY', 'INTERN']),
      remote: z.boolean(),
      // Where the role is based, or for a remote role nothing.
      city: text.optional(),
      // Where the role is, or where a remote applicant may live.
      countries: z.array(countryCode).default([]),
    })
    .optional(),
});

// One of the six service areas at /services/<file name>/.
export const pillarSchema = z.object({
  ...built,
  order: z.number().int(),
});

// One of a Pillar's services at /services/<pillar>/<file name>/.
export const serviceSchema = z.object({ ...built, pillar: z.enum(pillarSlugs), order: z.number().int() });

// The body is the bio.
export const teamMemberSchema = z.object({
  name: text,
  role: text,
  teams: z.array(z.enum(teamSlugs)).default([]),
  order: z.number().int(),
  photo: image,
  linkedin: z.url().optional(),
  email: z.email().optional(),
});

export const officeSchema = z.object({
  name: text,
  country: text,
  // The address as search engines read it (#54): the country's ISO code and
  // the postcode, which `address` also shows to readers.
  countryCode,
  city: text,
  postalCode: text.optional(),
  address: z.array(text).min(1),
  phone: text.optional(),
  image: image.optional(),
  directions: z.url().optional(),
  order: z.number().int(),
});

export type PageData = z.infer<typeof pageSchema>;
export type PillarData = z.infer<typeof pillarSchema>;
export type ServiceData = z.infer<typeof serviceSchema>;
export type TeamMemberData = z.infer<typeof teamMemberSchema>;
export type OfficeData = z.infer<typeof officeSchema>;

// What a file must hold, before defaults are filled in; the importer writes these.
export type PillarFile = z.input<typeof pillarSchema>;
export type ServiceFile = z.input<typeof serviceSchema>;
export type PageFile = z.input<typeof pageSchema>;
export type TeamMemberFile = z.input<typeof teamMemberSchema>;
export type SectionFile = z.input<typeof sectionSchema>;
