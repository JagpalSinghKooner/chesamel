// The icons a content file may give a card (`icon` in a Cards Section, #43):
// Careers' benefits. Kept apart from icons.ts, which imports the icon
// drawings, so the content schema can read the names alone. Add a name here
// to let content use it; it must be one of icons.ts's.
import type { IconName } from './icons';

export const cardIcons = ['award', 'heart-handshake', 'party-popper', 'sun', 'scale', 'dog'] as const satisfies readonly IconName[];
