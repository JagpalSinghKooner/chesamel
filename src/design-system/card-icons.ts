// The icons a content file may give a card (`icon` in a Cards Section, #43):
// Careers' benefits. Kept apart from icons.ts, which imports the icon
// drawings, so the content schema can read the names alone. Add a name here
// to let content use it; it must be one of icons.ts's.
import type { IconName } from './icons';

export const cardIcons = ['award', 'heart-handshake', 'party-popper', 'sun', 'scale', 'dog'] as const satisfies readonly IconName[];

// Live's drawings in several colours, which a card's `icon` may name too:
// Who We Are's Our Approach steps (#68). Each is live's inline SVG copied
// as it is, colours included, into public/images/approach/ and shown as an
// image (ADR-0005: a drawing in several colours is an image, not an Icon).
// Decorative: the card's heading names it.
export const cardIllustrations = {
  planning: '/images/approach/planning.svg',
  teamwork: '/images/approach/teamwork.svg',
  collaboration: '/images/approach/collaboration.svg',
  opportunity: '/images/approach/opportunity.svg',
  'business-goal': '/images/approach/business-goal.svg',
} as const;

export type CardIllustration = keyof typeof cardIllustrations;

// Every name a card's `icon` may take.
export const cardIconNames = [...cardIcons, ...(Object.keys(cardIllustrations) as CardIllustration[])] as [
  (typeof cardIcons)[number] | CardIllustration,
  ...((typeof cardIcons)[number] | CardIllustration)[],
];

export const isCardIllustration = (name: string): name is CardIllustration => name in cardIllustrations;
