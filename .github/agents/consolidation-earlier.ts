// The hiccups earlier Consolidation tickets cite (#177's Q7, #246): each is
// chesamel-bot's issue (open or closed) whose body holds the hidden marker.
// The daily check reads them to count new hiccups, and the apply job to pick
// which repeats open a ticket. #356: the hiccups a closed one cites stop
// counting as open.

import { BOT } from './engine.ts';
import { closedCitedOf, hiccupsOf } from './consolidation-rules.ts';
import { all } from './github.ts';

/** Every earlier Consolidation ticket: the hiccups it cites, and whether it is closed. One listing. */
export async function consolidationTickets(): Promise<{ cited: string[]; closed: boolean }[]> {
  return (await all<{ body: string | null; state: string; user: { login: string } | null; pull_request?: unknown }>(`/issues?state=all&creator=${encodeURIComponent(BOT)}`, 3000))
    .filter((i) => !i.pull_request && i.user?.login === BOT)
    .map((i) => ({ cited: hiccupsOf(i.body), closed: i.state === 'closed' }))
    .filter((t) => t.cited.length);
}

export async function earlierCited(): Promise<string[][]> {
  return (await consolidationTickets()).map((t) => t.cited);
}

export { closedCitedOf };
