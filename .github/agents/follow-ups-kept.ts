// A fix run must not lose a follow-up from its pull request's body (#337).
// A fix round once rebuilt the body from the diff and silently dropped a
// whole `## Follow-ups` item (#305's Blog paging, now #336) and another
// item's `existing: #295`. The Report job compares the body the run started
// from with the body now, using this pure function (tests in
// tests/site-agents-follow-ups-kept.spec.ts).
//
// Settled on #337 (decision 3): items are matched by `where` + `source`. A
// loss is an earlier item with no match afterwards, or a match that lost its
// `existing: #n`. Any other change (a reworded `what`) passes. An earlier line
// that doesn't parse as an item is not compared.
//
// #977 (follow-up from #953): a loss the Project Manager already answered
// passes. It is answered when one of chesamel-bot's "Question for the Project
// Manager" comments on the ticket is about a follow-up and names the item's
// `where`, and a Project Manager comment comes after it (unansweredLosses()).
// Without that, #953's fix round dropped an item as the Project Manager had
// answered and was stopped anyway, so they confirmed it a second time.

import { followUpsSection, parseLine, type FollowUp } from './follow-ups.ts';
import { BOT, PROJECT_MANAGER } from './engine.ts';
import { TOP_LINE } from './audience.ts';

function items(body: string | null | undefined): { line: string; item: FollowUp }[] {
  const section = followUpsSection(body);
  if (section === null) return [];
  const out: { line: string; item: FollowUp }[] = [];
  for (const line of section.split('\n')) {
    if (!/^\s*[-*]\s+/.test(line)) continue;
    const r = parseLine(line);
    if (r.ok) out.push({ line: line.trim(), item: r.item });
  }
  return out;
}

const key = (f: FollowUp) => `${f.where.trim()}\u0000${f.source.trim()}`;

function lost(before: string | null | undefined, after: string | null | undefined) {
  const later = items(after);
  return items(before).filter(({ item }) => {
    const matches = later.filter((l) => key(l.item) === key(item));
    if (!matches.length) return true;
    return item.existing !== null && matches.every((m) => m.item.existing === null);
  });
}

/** The earlier body's follow-up lines the later body lost, as they were written. */
export function lostFollowUps(before: string | null | undefined, after: string | null | undefined): string[] {
  return lost(before, after).map(({ line }) => line);
}

export interface TicketComment {
  user: { login: string } | null;
  created_at: string;
  body: string;
}

const isQuestion = (c: TicketComment) =>
  c.user?.login === BOT && c.body.trim().split('\n')[0].trim() === TOP_LINE['project-manager'] && /follow-?ups?\b/i.test(c.body);

/** #977: the item was asked about in a Project Manager question on the ticket, and they answered after it. */
function answered(item: FollowUp, comments: TicketComment[]): boolean {
  const where = item.where.trim();
  if (!where) return false;
  return comments.some(
    (q) => isQuestion(q) && q.body.includes(where) && comments.some((a) => a.user?.login === PROJECT_MANAGER && a.created_at > q.created_at),
  );
}

/** lostFollowUps(), less the losses the Project Manager already answered on the ticket (#977). */
export function unansweredLosses(before: string | null | undefined, after: string | null | undefined, ticketComments: TicketComment[]): string[] {
  return lost(before, after)
    .filter(({ item }) => !answered(item, ticketComments))
    .map(({ line }) => line);
}

/** The Report job's comment when a fix run lost follow-ups. */
export function lostComment(pr: number, lost: string[]): string {
  return [
    `the fix run on #${pr} lost ${lost.length === 1 ? 'a follow-up' : `${lost.length} follow-ups`} from the pull request's \`## Follow-ups\` (#337): each is gone, or lost its \`existing: #n\`. Put ${lost.length === 1 ? 'it' : 'them'} back in #${pr}'s body, or confirm the loss is intended:`,
    '',
    ...lost.map((l) => `    ${l}`),
  ].join('\n');
}
