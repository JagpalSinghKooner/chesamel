// Status questions (#966; ADR-0016 decision 37, Q31; Q40 on #18's
// follow-ups): "Where's my request?" (or the like) in a Slack request's
// thread gets a plain status at once ("2 of 3 tasks done, the design part
// waits for Jagpal's go-ahead"). Plain word matching in the dispatcher's
// `slack` job, no model run, so it answers in seconds. First names only
// (decision 2). Pure rules with no network, so
// tests/site-agents-slack-status.spec.ts runs them on fixtures. Used by:
//
//   slack-receive.ts  dispatcher.yml `slack`  a typed thread reply that asks for the status
//
// The answer only reads: it changes nothing on GitHub, starts no run and is
// never copied onto the request.

import { NEEDS_HUMAN, NEEDS_INFO, IN_PROGRESS, PARKED } from './engine.ts';
import { slackSafe, type IntakeState } from './slack-summary.ts';
import { and, type ChangeKind } from './slack-split.ts';

/** Words that may open or close a status question without changing it. */
const OPENERS = /^(?:(?:hi|hey|hello|so|ok|okay|sorry|quick question)\b[\s,!.:-]*)+/;
const CLOSERS = /(?:[\s,!.:-]*\b(?:please|pls|thanks|thank you|cheers|then|now|so far|at all)\b)+$/;

/** The whole question, after OPENERS and CLOSERS: anything more is a reply about the request itself. */
const ASKS: RegExp[] = [
  /^where(?:'s| is) (?:my|this|the|our) request(?: at)?$/,
  /^where(?:'s| is) (?:it|this|that)(?: at| up to)?$/,
  /^where are we(?: at| up to)?(?: (?:with|on) (?:this|it|that|my request|the request))?$/,
  /^(?:what's|what is) the (?:status|progress|latest|update|news)(?: (?:on|with|of) (?:this|it|that|my request|the request))?$/,
  /^(?:any|an) (?:update|updates|news|progress)(?: (?:on|with) (?:this|it|that|my request|the request|this request))?(?: yet)?$/,
  /^(?:what's|what is) (?:happening|going on) (?:with|on) (?:this|it|that|my request|the request|this request)$/,
  /^when (?:will|is) (?:it|this|that|my request|the request) (?:be )?(?:done|ready|finished|live)$/,
  /^(?:eta|how long now|how much longer)$/,
  /^(?:status|progress)(?: update| check)?$/,
  /^how(?:'s| is) (?:it|this|that|my request|the request) (?:going|coming along|getting on|looking)$/,
  /^(?:is|has) (?:it|this|that|my request|the request|my change) (?:been )?(?:done|ready|finished|live|started)(?: yet)?$/,
];

/** Decision 37 (Q40): does this typed reply ask where the request is? Plain word matching only. */
export function isStatusQuestion(text: string): boolean {
  const t = text
    .toLowerCase()
    .replace(/[‘’`]/g, "'")
    .replace(/:[a-z0-9_+-]+:/g, ' ') // Slack emoji
    .replace(/[?!.\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(OPENERS, '')
    .replace(CLOSERS, '')
    .replace(/[?!.,\s]+$/g, '')
    .trim();
  return !!t && t.length <= 60 && ASKS.some((r) => r.test(t));
}

/**
 * Where one Role ticket of the request stands:
 * - `done`: closed as completed (merged);
 * - `dropped`: closed as not planned (cancelled, or rewritten by a late
 *   change), or an open `parked` follow-up, which never holds its parent
 *   (decision 41): neither counts;
 * - `stopped`: `needs-human`, with the Project Manager;
 * - `go-ahead`: `needs-info` with the "Go ahead?" question (Q5 on #18);
 * - `question`: any other `needs-info`;
 * - with an open pull request: `checking` before its Preview is posted,
 *   `approve` waiting for the Requester's Approve, `pm-approve` for the
 *   Project Manager's (#951), `approved` once every Approve it needs is in;
 * - `building`: `in-progress`; `waiting`: anything else (queued or blocked).
 */
export type PartState = 'done' | 'dropped' | 'stopped' | 'go-ahead' | 'question' | 'checking' | 'approve' | 'pm-approve' | 'approved' | 'building' | 'waiting';

export interface StatusPart {
  state: PartState;
  /** The ticket's change kind (slack-approved.ts changeOf), null when it has none. */
  change: ChangeKind | null;
}

export function partState(o: {
  open: boolean;
  stateReason?: string | null;
  labels: string[];
  /** Its newest chesamel-bot comment is the "Go ahead?" question (GO_AHEAD_MARK). */
  goAhead: boolean;
  /** Its open pull request, as the Preview's Approve reads it (slack-receive.ts previewClick). */
  pull: { previewPosted: boolean; approved: boolean; needsPm: boolean; pmApproved: boolean } | null;
}): PartState {
  if (!o.open) return o.stateReason === 'completed' ? 'done' : 'dropped';
  if (o.labels.includes(PARKED)) return 'dropped';
  if (o.labels.includes(NEEDS_HUMAN)) return 'stopped';
  if (o.labels.includes(NEEDS_INFO)) return o.goAhead ? 'go-ahead' : 'question';
  if (o.pull) {
    if (!o.pull.previewPosted) return 'checking';
    if (!o.pull.approved) return 'approve';
    return o.pull.needsPm && !o.pull.pmApproved ? 'pm-approve' : 'approved';
  }
  return o.labels.includes(IN_PROGRESS) ? 'building' : 'waiting';
}

const KIND_NAME: Record<ChangeKind, string> = { content: 'content', repair: 'repair', design: 'design', layout: 'layout', seo: 'SEO' };

/** What an unfinished part is doing, said of one part and of several. */
function doing(s: Exclude<PartState, 'done' | 'dropped'>, requester: string, pm: string): [string, string] {
  switch (s) {
    case 'stopped':
      return [`has stopped and is with ${pm} to sort out`, `have stopped and are with ${pm} to sort out`];
    case 'go-ahead':
      return [`waits for ${pm}'s go-ahead`, `wait for ${pm}'s go-ahead`];
    case 'question':
      return [`has a question for ${pm}`, `have a question for ${pm}`];
    case 'checking':
      return ['is built and being checked', 'are built and being checked'];
    case 'approve':
      return [`waits for ${requester}'s Approve on its Preview`, `wait for ${requester}'s Approve on their Previews`];
    case 'pm-approve':
      return [`waits for ${pm}'s Approve on its Preview`, `wait for ${pm}'s Approve on their Previews`];
    case 'approved':
      return ['is approved and on its way to the website', 'are approved and on their way to the website'];
    case 'building':
      return ['is being built', 'are being built'];
    case 'waiting':
      return ['waits to start', 'wait to start'];
  }
}

/** "2 of 3 tasks done, the design part waits for Jagpal's go-ahead." or "All done." */
function tasksLine(parts: StatusPart[], requester: string, pm: string): string {
  const counted = parts.filter((p) => p.state !== 'dropped');
  const done = counted.filter((p) => p.state === 'done').length;
  if (done === counted.length) return counted.length === 1 ? 'All done.' : `All ${counted.length} tasks done.`;
  const groups: { state: Exclude<PartState, 'done' | 'dropped'>; change: ChangeKind | null; n: number }[] = [];
  for (const p of counted) {
    if (p.state === 'done' || p.state === 'dropped') continue;
    const g = groups.find((x) => x.state === p.state && x.change === p.change);
    if (g) g.n++;
    else groups.push({ state: p.state, change: p.change, n: 1 });
  }
  const said = groups.map((g) => {
    const [one, many] = doing(g.state, requester, pm);
    const kind = g.change ? KIND_NAME[g.change] : null;
    if (g.n === 1) return `${kind ? `the ${kind} part` : 'one part'} ${one}`;
    return `${g.n} ${kind ? `${kind} parts` : 'parts'} ${many}`;
  });
  return `${done} of ${counted.length} ${counted.length === 1 ? 'task' : 'tasks'} done, ${and(said)}.`;
}

/**
 * Decision 37: the plain status of one Slack request, for its thread. `pm` is
 * the Project Manager's first name from people.json; `parts` are its Role
 * tickets (sub-issues), oldest first.
 */
export function statusText(o: {
  requester: string;
  pm: string;
  open: boolean;
  stateReason?: string | null;
  labels: string[];
  state: IntakeState | null;
  parts: StatusPart[];
}): string {
  const requester = slackSafe(o.requester);
  const pm = slackSafe(o.pm);
  const s = o.state;
  if (s?.stage === 'cancelled') return 'This request was cancelled.';
  if (s?.stage === 'expired') return 'This request closed because its summary had no answer for 5 days. Post it again as a new message to start over.';
  const counted = o.parts.filter((p) => p.state !== 'dropped');
  if (!o.open && (o.stateReason !== 'completed' || !counted.length)) return 'This request is closed, so nothing more will happen on it.';
  const out: string[] = [];
  if (o.labels.includes(NEEDS_HUMAN)) out.push(`This request is with ${pm} to sort out.`);
  // Before the split, or a late change (#924) still being settled.
  if (!s) out.push("This request is still being read. You'll hear here soon.");
  else if (s.stage === 'question') out.push(`It waits for ${requester} to answer the questions above.`);
  else if (s.stage === 'pm-question') out.push(`It waits for one answer from ${pm}.`);
  else if (s.stage === 'summary') out.push(`It waits for ${requester} to press That's everything, start on the summary above.`);
  else if (s.stage === 'change') out.push(`It waits for ${requester} to say here what to add or change.`);
  if (counted.length) out.push(tasksLine(counted, requester, pm));
  else if (s?.stage === 'confirmed') out.push('Confirmed, and the work is being planned.');
  // #952: a Needs changes waiting for its answer.
  if (s?.changes && !s.changes.escalated) out.push(`It waits for ${requester} to say here what should be different.`);
  return out.join(' ');
}
