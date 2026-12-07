// The hiccups earlier Consolidation tickets cite (#177's Q7, #246): each is
// chesamel-bot's issue (open or closed) whose body holds the hidden marker,
// or, since #635, the Project Manager's, whose marker a same-cause comment
// widened. The daily check reads them to count new hiccups, and the apply job
// to pick which repeats open a ticket. #356: the hiccups a closed one cites
// stop counting as open, whichever way it was closed (#476).
//
// #635: the daily check also lists the open tickets the model is shown, so a
// repeat can name one with the same cause (openTickets).

import { BOT, PROJECT_MANAGER } from './engine.ts';
import { closedCitedOf, consolidationTicketsOf, openTicketsOf, type OpenTicket } from './consolidation-rules.ts';
import { all } from './github.ts';

/** Every earlier Consolidation ticket: the hiccups it cites, and whether it is closed. One listing per author. */
export async function consolidationTickets(): Promise<{ cited: string[]; closed: boolean }[]> {
  type Listed = Parameters<typeof consolidationTicketsOf>[0][number];
  const issues = (await Promise.all([BOT, PROJECT_MANAGER].map((login) => all<Listed>(`/issues?state=all&creator=${encodeURIComponent(login)}`, 3000)))).flat();
  return consolidationTicketsOf(issues);
}

/** #635: the open tickets the model is shown (the Project Manager's and chesamel-bot's). */
export async function openTickets(): Promise<OpenTicket[]> {
  return openTicketsOf(await all<Parameters<typeof openTicketsOf>[0][number]>('/issues?state=open&sort=created&direction=asc', 1000));
}

export { closedCitedOf };
