// The hiccups earlier Consolidation tickets cite (#177's Q7, #246): each is
// chesamel-bot's issue (open or closed) whose body holds the hidden marker.
// The daily check reads them to count new hiccups, and the apply job to pick
// which repeats open a ticket.

import { BOT } from './engine.ts';
import { hiccupsOf } from './consolidation-rules.ts';
import { all } from './github.ts';

export async function earlierCited(): Promise<string[][]> {
  return (await all<{ body: string | null; user: { login: string } | null; pull_request?: unknown }>(`/issues?state=all&creator=${encodeURIComponent(BOT)}`, 3000))
    .filter((i) => !i.pull_request && i.user?.login === BOT)
    .map((i) => hiccupsOf(i.body))
    .filter((ids) => ids.length);
}
