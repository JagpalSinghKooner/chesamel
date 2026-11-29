// Reading Case Studies and Industries for pages: newest first, with their
// address and the details a card shows.

import { getCollection, type CollectionEntry } from 'astro:content';
import type { PillarSlug, IndustrySlug } from '../data/taxonomy';
import { newestFirst } from './shared';

export type CaseStudy = CollectionEntry<'caseStudies'>;
export type Industry = CollectionEntry<'industries'>;

export interface CaseStudySummary {
  title: string;
  address: string;
  date: Date;
  client?: string;
  image: { src: string; alt: string };
  pillars: PillarSlug[];
  industries: IndustrySlug[];
}

export const caseStudyAddress = (caseStudy: CaseStudy) => `/case-studies/${caseStudy.id}/`;
export const industryAddress = (industry: Industry) => `/industries/${industry.id}/`;

export function summariseCaseStudy(caseStudy: CaseStudy): CaseStudySummary {
  const { title, date, client, image, pillars, industries } = caseStudy.data;
  return { title, address: caseStudyAddress(caseStudy), date, client, image, pillars, industries };
}

export async function getCaseStudies(): Promise<CaseStudy[]> {
  const all = await getCollection('caseStudies');
  return all.sort(newestFirst);
}

// In the order the live site shows their cards.
export async function getIndustries(): Promise<Industry[]> {
  return (await getCollection('industries')).sort((a, b) => a.data.order - b.data.order);
}

// "Our Related Case Studies" (#44): the newest Case Studies other than this
// one. `all` is newest first (getCaseStudies). No Pillar or Industry
// matching, as settled in #44.
export function related(caseStudy: CaseStudy, all: CaseStudy[], limit = 3): CaseStudy[] {
  return all.filter((c) => c.id !== caseStudy.id).slice(0, limit);
}
