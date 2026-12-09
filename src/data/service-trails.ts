// The middle step of a Service page's breadcrumb, where live's isn't its
// Pillar's title and address. Every other Service page shows its Pillar there.
//
// Investments (#1092, the Project Manager, 9 Dec 2026: "copy live"): live
// reads "ESG Solutions", linked to its old /services/digital-evolution/ on two
// pages and not linked on Strategy and Integration (`node
// scripts/measure-live/text.mjs /services/investment-impact-transformation/<service>/`,
// 9 Dec 2026). That old address redirects to /services/digital-transformation/
// (public/_redirects), so ours links there directly, with no redirect hop.
import type { Trail } from '../components/lib/trails';

const esg = 'ESG Solutions';
const digitalTransformation = '/services/digital-transformation/';

/** Keyed by the Service's id, `<pillar>/<service>`. */
export const serviceParents: Record<string, Trail[number]> = {
  'investment-impact-transformation/environmental-sustainability': { label: esg, href: digitalTransformation },
  'investment-impact-transformation/social-governance': { label: esg, href: digitalTransformation },
  'investment-impact-transformation/strategy-integration': { label: esg },
};
