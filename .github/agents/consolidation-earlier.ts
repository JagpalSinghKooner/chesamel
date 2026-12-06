// The hiccups earlier Consolidation tickets cite (#177's Q7, #246): each is
// chesamel-bot's issue (open or closed) whose body holds the hidden marker.
// The daily check reads them to count new hiccups, and the apply job to pick
// which repeats open a ticket. #356: the hiccups a closed one cites stop
// counting as open, whichever way it was closed (#476).

import { BOT } from './engine.ts';
import { closedCitedOf, consolidationTicketsOf } from './consolidation-rules.ts';
import { all } from './github.ts';

/** Every earlier Consolidation ticket: the hiccups it cites, and whether it is closed. One listing. */
export async function consolidationTickets(): Promise<{ cited: string[]; closed: boolean }[]> {
  return consolidationTicketsOf(await all<Parameters<typeof consolidationTicketsOf>[0][number]>(`/issues?state=all&creator=${encodeURIComponent(BOT)}`, 3000));
}

export { closedCitedOf };
