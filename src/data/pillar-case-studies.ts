// The Case Studies a Pillar's "Explore our Related Case Studies" slider shows,
// in live's order (#855). Live picks them by hand for each Pillar: they don't
// follow the Case Studies' own `pillars` (Digital Transformation is the main
// Pillar of 5 Case Studies, live shows 3; AI & Machine Learning shows a
// Marketing Engine one). Measured by #854's Brief with `measure.mjs` and
// `motion.mjs` on 7 Dec 2026, and again for #855. Each is a slug under
// src/content/case-studies/.
import type { PillarSlug } from './taxonomy';

export const pillarCaseStudies: Record<PillarSlug, string[]> = {
  'digital-transformation': [
    'amplifying-brand-presence-in-the-google-cloud-space',
    'optimising-employee-and-visitor-transport-management',
    'streamlining-processes-with-hubspot',
  ],
  'marketing-engine': ['google-financial-services-series', 'google-partnership-kickstart-2026-wembley', 'financial-services-community-inaugural-event'],
  'investment-impact-transformation': ['predicting-energy-output-with-ml', 'smart-grid-ai'],
  'hybrid-workforce': [
    'building-a-global-team-for-strategic-impact',
    'end-to-end-event-support',
    'influencer-engagement-on-youtube-shorts',
    'growing-youtubes-social-engagements',
    'b2b-marketing-for-ebay',
    'google-digital-garage',
    'google-sales-blitz',
    'on-site-teams-at-google',
  ],
  'ai-machine-learning': ['boosting-customer-experience-with-chatbots', 'augmenting-cybersecurity-with-ai', 'ai-driven-biomedicine'],
  'bi-data-analytics': ['business-intelligence-in-finance', 'enabling-predictive-maintenance', 'visualising-data-in-real-time'],
};
