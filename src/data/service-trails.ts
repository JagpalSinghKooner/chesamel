// A Service page's breadcrumb, where live's isn't Home / What We Do / its
// Pillar / its H1. Every other Service page shows its Pillar and its title.
// Each read with `node scripts/measure-live/text.mjs
// /services/<pillar>/<service>/` (#1092, #1149, 9 Dec 2026).
//
// Investments (#1092, the Project Manager, 9 Dec 2026: "copy live"): live
// reads "ESG Solutions", linked to its old /services/digital-evolution/ on two
// pages and not linked on Strategy and Integration. Digital Transformation
// (#1149): live reads "Digital Evolution", linked to that same old address.
// It redirects to /services/digital-transformation/ (public/_redirects), so
// ours links there directly, with no redirect hop.
import type { Trail } from '../components/lib/trails';

const esg = 'ESG Solutions';
const digitalTransformation = '/services/digital-transformation/';
const digitalEvolution = { label: 'Digital Evolution', href: digitalTransformation };

/**
 * The middle step, keyed by the Service's id, `<pillar>/<service>`; `null`
 * where live has none (Home / What We Do / the page).
 */
export const serviceParents: Record<string, Trail[number] | null> = {
  'digital-transformation/digital-experience-customer-engagement': digitalEvolution,
  'digital-transformation/digital-strategy-and-transformation': digitalEvolution,
  'digital-transformation/emerging-technologies-innovation': digitalEvolution,
  'hybrid-workforce/hr-transformation-technology': null,
  'hybrid-workforce/leadership-development-coaching': null,
  'investment-impact-transformation/environmental-sustainability': { label: esg, href: digitalTransformation },
  'investment-impact-transformation/social-governance': { label: esg, href: digitalTransformation },
  'investment-impact-transformation/strategy-integration': { label: esg },
};

/** The last step, where live's differs from the H1, keyed as above. */
export const serviceLabels: Record<string, string> = {
  'bi-data-analytics/solutions-insights': 'BI Solution Development and Deployment',
  'digital-transformation/digital-experience-customer-engagement': 'Digital Experience & Customer Engagement',
  'digital-transformation/emerging-technologies-innovation': 'Emerging Technologies & Innovation',
  'investment-impact-transformation/social-governance': 'Social & Governance',
  'investment-impact-transformation/strategy-integration': 'Strategy & Integration',
  'marketing-engine/digital-marketing-analytics': 'Digital Marketing & Analytics',
};
