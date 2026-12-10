// The Coordinator's `watch` mode (#632, ADR-0013 decision 5), as pure
// functions with no network, so tests/site-agents-coordinator-watch.spec.ts
// can run them on fixtures. The scripts that use them:
//
//   watch-context.ts  role-coordinator.yml  the open tickets the model reads
//   watch-apply.ts    role-coordinator.yml  stalls, merged tickets, then the model's answer
//
// What `watch` may do on its own, each with a comment saying why:
// - restart a ticket carrying `in-progress` with no Role run for 2 hours,
//   once; a second stall adds `needs-human` naming what stalled (Q16);
// - close a ticket whose pull request merged;
// - close a duplicate in favour of the ticket holding the Project Manager's
//   answers (else the older one), copying what the closed one adds;
// - suggest a priority on each `needs-triage` ticket;
// - give an open gate ticket `role:harness-developer`;
// - merge a circle, 3 or more open tickets on one area within 7 days, into
//   one ticket labelled `circle`, listed under Needs you (#637, Q21);
// - promote a `parked` `priority:high` issue to `needs-triage` (#637, Q17).
// It never answers `needs-info`, clears `needs-human`, settles a choice or
// edits a Settled decision: its answer has no field that could.
//
// Stalls, merged tickets and promotions need no judgement, so the apply job
// finds them from GitHub's own data; the model only names duplicates,
// priorities, gate tickets and circles ("one area" is its judgement), and the
// apply job checks each against GitHub before acting.

// #920: isRequest() counts a slack-request as a request too, so the watch never closes, merges or gates one.
import { AGENT_PR, AWAITING_PM, BOT, IN_PROGRESS, isRequest, NEEDS_HUMAN, NEEDS_INFO, PARKED, PROJECT_MANAGER, alsoTicketsOf, isTrusted, roleOf, roleTitle, roleWorkflow, ticketOf } from './engine.ts';
import { quietAllMentions } from './coordinator-rules.ts';

export const WATCH_FAILED = 'watch-failed';
export const NEEDS_TRIAGE = 'needs-triage';
export const HARNESS_ROLE = 'role:harness-developer';
export const PRIORITIES = ['high', 'medium', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];
/** No Role run for this long while `in-progress` is a stall (Q16). */
export const STALL_HOURS = 2;
/** The Roles whose runs hold `in-progress`, by their workflows' names. */
export const SLOT_ROLES = ['developer', 'content-writer', 'seo-specialist', 'harness-developer', 'designer'] as const;
/** Caps on one answer, so a fooled model can't flood the tracker. */
export const MAX_DUPLICATES = 20;
export const MAX_PRIORITIES = 30;
export const MAX_GATES = 20;
export const MAX_TEXT = 1000;
/** #637 (Q21): an area with this many open tickets or more… */
export const CIRCLE_MIN = 3;
/** …all opened within this many days of each other is a possible circle. */
export const CIRCLE_DAYS = 7;
/** The label the kept ticket of a merged circle gets; the status issue lists it under Needs you. */
export const CIRCLE = 'circle';
export const MAX_CIRCLES = 10;
/** At most this many tickets in one circle, the kept one included. */
export const MAX_CIRCLE_TICKETS = 10;
export const MAX_AREA = 200;
/** #637 (Q17): the one priority `watch` promotes from `parked`; medium and low wait for the Project Manager. */
export const PROMOTE_PRIORITY = 'priority:high';

export const WATCH_MARK = {
  restart: '<!-- coordinator-watch: restart -->',
  stalled: '<!-- coordinator-watch: stalled -->',
  merged: '<!-- coordinator-watch: merged -->',
  duplicate: '<!-- coordinator-watch: duplicate -->',
  kept: '<!-- coordinator-watch: kept -->',
  priority: '<!-- coordinator-watch: priority -->',
  gate: '<!-- coordinator-watch: gate -->',
  circle: '<!-- coordinator-watch: circle -->',
  circleClosed: '<!-- coordinator-watch: circle-closed -->',
  promoted: '<!-- coordinator-watch: promoted -->',
} as const;

type Comment = { user: { login: string } | null; body: string | null };
const byBot = (cs: Comment[], mark: string) => cs.filter((c) => c.user?.login === BOT && (c.body ?? '').includes(mark)).length;

// ---------------------------------------------------------------- stalls

export interface RoleRun {
  title: string;
  status: string;
  conclusion: string | null;
  createdAt: string;
  updatedAt: string;
  url: string;
}

/**
 * A Coordinator `refresh` (#633) holds its stale ticket's slot too, so its runs
 * count as the ticket's, by run name `Coordinator: refresh #<n>`.
 */
export const REFRESH_RUN = 'Coordinator: refresh';

/** The newest Role run for ticket `n`, read from run names (`<Role>: <mode> #<n>`, or a refresh's), or null. */
export function latestRun(runs: RoleRun[], n: number): RoleRun | null {
  const names = SLOT_ROLES.map(roleTitle).join('|');
  const re = new RegExp(`^(?:(?:${names}): [a-z-]+|${REFRESH_RUN}) #${n}$`);
  return runs.filter((r) => re.test(r.title)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

/**
 * A usage-limit wait for ticket `n` still queued or sleeping (#322): its run
 * is named `Usage limit wait: role-<role>.yml #<n>` (usage-limit-wait.yml's
 * run-name). The ticket keeps its slot while it waits, so it isn't stalled.
 */
export function limitWait(runs: RoleRun[], n: number): RoleRun | null {
  // #633: role-coordinator.yml's wait is a refresh's, the only Coordinator mode holding a slot.
  const files = [...SLOT_ROLES, 'coordinator'].map((r) => roleWorkflow(r).replace(/\./g, '\\.')).join('|');
  const re = new RegExp(`^Usage limit wait: (?:${files}) #${n}$`);
  return runs.filter((r) => re.test(r.title) && r.status !== 'completed').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

export interface StallFacts {
  number: number;
  labels: string[];
  /** A usage-limit wait for it still queued or sleeping (limitWait), or null. */
  limitWait: RoleRun | null;
  /** An open agent pull request names it: it waits on review, checks or approval, not stalled. */
  openPull: boolean;
  /** A merged pull request names it: closeMerged decides it. */
  mergedPull: boolean;
  /** When `in-progress` was last added, from the issue's events. */
  inProgressSince: string | null;
  lastRun: RoleRun | null;
}

export type StallVerdict = { stalled: false; why: string } | { stalled: true; what: string };

/**
 * Whether a ticket is stalled (Q16): it carries `in-progress`, waits on no one
 * (no stop label, no open pull request), no Role run for it is queued or
 * running, and nothing has happened for STALL_HOURS since `in-progress` was
 * added or its last Role run ended.
 */
export function stallVerdict(t: StallFacts, now: Date): StallVerdict {
  // #1225 decision 5: its pull request waits only for the Project Manager, never a stall.
  if (t.labels.includes(AWAITING_PM)) return { stalled: false, why: `${AWAITING_PM}: its pull request waits only for the Project Manager (#1225)` };
  if (!t.labels.includes(IN_PROGRESS)) return { stalled: false, why: `not ${IN_PROGRESS}` };
  if (t.labels.includes(NEEDS_INFO) || t.labels.includes(NEEDS_HUMAN)) return { stalled: false, why: 'waiting on the Project Manager' };
  if (t.openPull) return { stalled: false, why: 'its pull request is open' };
  if (t.mergedPull) return { stalled: false, why: 'its pull request merged' };
  if (t.lastRun && t.lastRun.status !== 'completed') return { stalled: false, why: `its run is ${t.lastRun.status}` };
  // #322: a waiting Role ticket keeps its slot; restarting it would only hit the limit again.
  if (t.limitWait) return { stalled: false, why: `it waits for the usage limit (${t.limitWait.url})` };
  const since = [t.inProgressSince ?? '', t.lastRun?.updatedAt ?? ''].sort().pop();
  if (!since) return { stalled: false, why: `no time for ${IN_PROGRESS}` };
  if (now.getTime() - Date.parse(since) < STALL_HOURS * 3600_000) return { stalled: false, why: `quiet for under ${STALL_HOURS} hours` };
  const what =
    t.lastRun && t.lastRun.updatedAt >= (t.inProgressSince ?? '')
      ? `its last Role run, ${t.lastRun.url}, ended ${t.lastRun.conclusion ?? 'without a result'} at ${t.lastRun.updatedAt} and nothing has run since`
      : `no Role run has started since \`${IN_PROGRESS}\` was added at ${t.inProgressSince}`;
  return { stalled: true, what };
}

/** Q16: the first stall restarts, any later one adds `needs-human`. Counted from chesamel-bot's restart comments. */
export const stallAction = (comments: Comment[]): 'restart' | 'needs-human' => (byBot(comments, WATCH_MARK.restart) ? 'needs-human' : 'restart');

export function restartComment(what: string): string {
  return `${WATCH_MARK.restart}\nThe Coordinator's watch found this ticket stalled: ${what} (more than ${STALL_HOURS} hours, #632). It restarts it once: \`${IN_PROGRESS}\` comes off and \`ready-for-agent\` goes back on, so the dispatcher starts it again. A second stall adds \`${NEEDS_HUMAN}\`.`;
}

export function stalledComment(what: string): string {
  return `${WATCH_MARK.stalled}\n@${PROJECT_MANAGER}, this ticket stalled again after the Coordinator's watch restarted it once: ${what} (#632, Q16). It is left for you with \`${NEEDS_HUMAN}\`, and its slot is freed. Take \`${NEEDS_HUMAN}\` off, or comment here, to run it again.`;
}

// ---------------------------------------------------------------- merged

/**
 * #681: the ticket a merged pull request names for `watch`, or null. Only a
 * pull request labelled \`agent-pr\` (its \`Ticket: #<n>\` line, else its \`<n>-\`
 * branch) or one whose body carries a \`Ticket: #<n>\` line counts: a \`<n>-\`
 * branch name alone never closes a ticket.
 */
export function mergedTicketOf(p: { body: string | null; head: { ref: string }; labels?: { name: string }[] }): number | null {
  if ((p.labels ?? []).some((l) => l.name === AGENT_PR)) return ticketOf(p.body, p.head.ref);
  return ticketOf(p.body);
}

/**
 * #1056: every ticket a merged pull request names for `watch`: its one from
 * mergedTicketOf(), then each its `Also:` line names (alsoTicketsOf(), #1029),
 * carrying `via`, the `Ticket:` one, since the apply job closes an `Also:`
 * ticket only when it passes #1174's checks against that ticket's parent
 * (alsoRefusal() in also-close.ts). None when it names no ticket.
 */
export function mergedTicketsOf(p: { body: string | null; head: { ref: string }; labels?: { name: string }[] }): { ticket: number; via?: number }[] {
  const t = mergedTicketOf(p);
  if (!t) return [];
  return [{ ticket: t }, ...alsoTicketsOf(p.body).filter((n) => n !== t).map((n) => ({ ticket: n, via: t }))];
}

export interface MergedFacts {
  number: number;
  labels: string[];
  body: string | null;
  /** Merged pull requests by the Project Manager or chesamel-bot naming it. */
  merged: { number: number; mergedAt: string }[];
  openPull: boolean;
  openChildren: number;
  /** When the ticket was last reopened, if ever. */
  reopenedAt: string | null;
  runActive: boolean;
}

/** An unticked acceptance criterion that only passes after merge (docs/agents/handoff.md): the ticket stays open for it. */
export const waitsAfterMerge = (body: string | null) => /^\s*[-*] \[ \][^\n]*verified after merge/im.test(body ?? '');

/**
 * Whether a ticket whose pull request merged but stayed open is closed now,
 * and by which pull request. Never one still being worked, waiting on the
 * Project Manager, a request or split parent with open children, one waiting
 * for a criterion verified after merge, or one reopened since the merge.
 */
export function closeMerged(t: MergedFacts): { close: true; pull: number } | { close: false; why: string } {
  const newest = [...t.merged].sort((a, b) => b.mergedAt.localeCompare(a.mergedAt))[0];
  if (!newest) return { close: false, why: 'no merged pull request names it' };
  if (t.openPull) return { close: false, why: 'another pull request for it is open' };
  if (t.labels.includes(NEEDS_INFO) || t.labels.includes(NEEDS_HUMAN)) return { close: false, why: 'waiting on the Project Manager' };
  if (isRequest(t.labels)) return { close: false, why: 'a change request' };
  if (t.openChildren) return { close: false, why: `${t.openChildren} open sub-issue(s)` };
  if (waitsAfterMerge(t.body)) return { close: false, why: 'a criterion verified after merge is unticked' };
  if (t.reopenedAt && t.reopenedAt > newest.mergedAt) return { close: false, why: `reopened after #${newest.number} merged` };
  if (t.runActive) return { close: false, why: 'a Role run for it is running' };
  return { close: true, pull: newest.number };
}

export function mergedComment(pull: number): string {
  return `${WATCH_MARK.merged}\nClosed by the Coordinator's watch: its pull request #${pull} merged, but the ticket stayed open (#632). Reopen it if work is left.`;
}

// ---------------------------------------------------------------- the model's answer

export interface Duplicate {
  close: number;
  keep: number;
  /** What the closed ticket adds that the kept one lacks, copied onto the kept one; "Nothing" when it adds nothing. */
  adds: string;
}
export interface PrioritySuggestion {
  ticket: number;
  priority: Priority;
  why: string;
}
export interface Gate {
  ticket: number;
  why: string;
}
/** #637 (Q21): one ticket of a circle to close into the kept one, and what it adds that the kept one lacks. */
export interface CircleMerge {
  ticket: number;
  adds: string;
}
/** #637 (Q21): 3 or more open tickets on one area (a page or component and the widths it names) within 7 days. */
export interface Circle {
  area: string;
  keep: number;
  merge: CircleMerge[];
  why: string;
}
export interface WatchOutput {
  action: 'watch';
  summary: string;
  tickets: [];
  /** `circles` is filled in as an empty list when the answer leaves it out (#637). */
  watch: { duplicates: Duplicate[]; priorities: PrioritySuggestion[]; gates: Gate[]; circles: Circle[] };
}

const whole = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v > 0;
const text = (v: unknown) => typeof v === 'string' && !!v.trim() && v.length <= MAX_TEXT;

/** Validates the model's `watch` answer. Any problem refuses the whole answer (needs-human on the watch-failed issue). */
export function parseWatch(raw: string): { ok: true; output: WatchOutput } | { ok: false; problems: string[] } {
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(raw);
  } catch {
    return { ok: false, problems: ['not JSON'] };
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, problems: ['not an object'] };
  const problems: string[] = [];
  const extra = Object.keys(o).filter((k) => !['action', 'summary', 'tickets', 'watch'].includes(k));
  if (extra.length) problems.push(`unknown fields: ${extra.join(', ')}`);
  if (o.action !== 'watch') problems.push(`action ${JSON.stringify(o.action)} isn't watch in mode watch`);
  if (typeof o.summary !== 'string' || !o.summary.trim() || o.summary.length > 4000) problems.push('summary must be 1 to 4000 characters');
  if (!Array.isArray(o.tickets) || o.tickets.length) problems.push('watch takes no tickets (an empty list)');
  const w = o.watch as Record<string, unknown> | undefined;
  if (!w || typeof w !== 'object' || Array.isArray(w)) return { ok: false, problems: [...problems, 'watch must be an object'] };
  // #637: an answer from before circles existed has none.
  if (w.circles === undefined) w.circles = [];
  const wExtra = Object.keys(w).filter((k) => !['duplicates', 'priorities', 'gates', 'circles'].includes(k));
  if (wExtra.length) problems.push(`watch: unknown fields ${wExtra.join(', ')}`);
  const list = (k: string, max: number, fields: string[], check: (x: Record<string, unknown>, at: string) => void) => {
    const v = w[k];
    if (!Array.isArray(v)) return problems.push(`watch.${k} must be a list`);
    if (v.length > max) problems.push(`watch.${k}: at most ${max}`);
    v.forEach((x, i) => {
      const at = `watch.${k} ${i + 1}`;
      if (!x || typeof x !== 'object' || Array.isArray(x)) return problems.push(`${at} isn't an object`);
      const bad = Object.keys(x).filter((f) => !fields.includes(f));
      if (bad.length) problems.push(`${at}: unknown fields ${bad.join(', ')}`);
      check(x, at);
    });
  };
  list('duplicates', MAX_DUPLICATES, ['close', 'keep', 'adds'], (x, at) => {
    if (!whole(x.close) || !whole(x.keep)) problems.push(`${at}: close and keep must be issue numbers`);
    else if (x.close === x.keep) problems.push(`${at}: a ticket can't duplicate itself`);
    if (!text(x.adds)) problems.push(`${at}: adds must be 1 to ${MAX_TEXT} characters`);
  });
  list('priorities', MAX_PRIORITIES, ['ticket', 'priority', 'why'], (x, at) => {
    if (!whole(x.ticket)) problems.push(`${at}: ticket must be an issue number`);
    if (!(PRIORITIES as readonly unknown[]).includes(x.priority)) problems.push(`${at}: priority must be one of ${PRIORITIES.join(', ')}`);
    if (!text(x.why)) problems.push(`${at}: why must be 1 to ${MAX_TEXT} characters`);
  });
  list('gates', MAX_GATES, ['ticket', 'why'], (x, at) => {
    if (!whole(x.ticket)) problems.push(`${at}: ticket must be an issue number`);
    if (!text(x.why)) problems.push(`${at}: why must be 1 to ${MAX_TEXT} characters`);
  });
  list('circles', MAX_CIRCLES, ['area', 'keep', 'merge', 'why'], (x, at) => {
    if (typeof x.area !== 'string' || !x.area.trim() || x.area.length > MAX_AREA) problems.push(`${at}: area must be 1 to ${MAX_AREA} characters`);
    if (!whole(x.keep)) problems.push(`${at}: keep must be an issue number`);
    if (!text(x.why)) problems.push(`${at}: why must be 1 to ${MAX_TEXT} characters`);
    const m = x.merge;
    if (!Array.isArray(m) || m.length < CIRCLE_MIN - 1 || m.length > MAX_CIRCLE_TICKETS - 1) {
      problems.push(`${at}: merge must list ${CIRCLE_MIN - 1} to ${MAX_CIRCLE_TICKETS - 1} tickets besides the kept one (a circle is ${CIRCLE_MIN} or more)`);
      return;
    }
    m.forEach((y, j) => {
      const at2 = `${at} merge ${j + 1}`;
      if (!y || typeof y !== 'object' || Array.isArray(y)) return problems.push(`${at2} isn't an object`);
      const bad = Object.keys(y).filter((f) => !['ticket', 'adds'].includes(f));
      if (bad.length) problems.push(`${at2}: unknown fields ${bad.join(', ')}`);
      if (!whole(y.ticket)) problems.push(`${at2}: ticket must be an issue number`);
      if (!text(y.adds)) problems.push(`${at2}: adds must be 1 to ${MAX_TEXT} characters`);
    });
    const ns = [x.keep, ...m.map((y: { ticket?: unknown }) => y?.ticket)];
    if (new Set(ns).size !== ns.length) problems.push(`${at}: a ticket listed twice (the kept one included)`);
  });
  if (!problems.length) {
    const dups = w.duplicates as Duplicate[];
    const closed = dups.map((d) => d.close);
    if (new Set(closed).size !== closed.length) problems.push('watch.duplicates: a ticket closed twice');
    if (dups.some((d) => closed.includes(d.keep))) problems.push('watch.duplicates: a kept ticket is also closed');
    for (const k of ['priorities', 'gates'] as const) {
      const ns = (w[k] as { ticket: number }[]).map((x) => x.ticket);
      if (new Set(ns).size !== ns.length) problems.push(`watch.${k}: a ticket listed twice`);
    }
    // #637: a ticket in two circles, or in a circle and a duplicate, would be closed or kept twice.
    const inCircles = (w.circles as Circle[]).flatMap((c) => [c.keep, ...c.merge.map((y) => y.ticket)]);
    if (new Set(inCircles).size !== inCircles.length) problems.push('watch.circles: a ticket in two circles');
    const inDups = new Set(dups.flatMap((d) => [d.close, d.keep]));
    if (inCircles.some((n) => inDups.has(n))) problems.push('watch.circles: a ticket also in watch.duplicates');
  }
  return problems.length ? { ok: false, problems } : { ok: true, output: o as unknown as WatchOutput };
}

/** What the apply job knows about one issue the model named. */
export interface IssueFacts {
  number: number;
  open: boolean;
  pull: boolean;
  author: string;
  labels: string[];
  createdAt: string;
  /** Comments typed from the Project Manager's own account. */
  pmComments: number;
  botComments: Comment[];
}

/** Q5: the kept ticket holds the Project Manager's answers; when both or neither do, the older one. */
export function keeperOf(a: IssueFacts, b: IssueFacts): number {
  if (!!a.pmComments !== !!b.pmComments) return a.pmComments ? a.number : b.number;
  return Math.min(a.number, b.number);
}

const ticketProblem = (i: IssueFacts | undefined, n: number): string | null => {
  if (!i) return `#${n} wasn't found`;
  if (i.pull) return `#${n} is a pull request`;
  if (!i.open) return `#${n} is closed`;
  if (!isTrusted(i.author)) return `#${n} was written by ${i.author}`;
  return null;
};

/** Why a proposed duplicate isn't closed, or null when it is. */
export function duplicateSkip(d: Duplicate, close: IssueFacts | undefined, keep: IssueFacts | undefined): string | null {
  const p = ticketProblem(close, d.close) ?? ticketProblem(keep, d.keep);
  if (p) return p;
  if (close!.labels.includes(IN_PROGRESS)) return `#${d.close} is in progress`;
  // #1225: its pull request waits for the Project Manager, as good as in progress.
  if (close!.labels.includes(AWAITING_PM)) return `#${d.close} is ${AWAITING_PM}`;
  if (isRequest(close!.labels)) return `#${d.close} is a change request`;
  const keeper = keeperOf(close!, keep!);
  if (keeper !== d.keep) return `#${keeper} is the one to keep (${close!.pmComments || keep!.pmComments ? "it holds the Project Manager's answers" : 'the older'})`;
  return null;
}

/** Why a priority suggestion isn't posted, or null when it is. */
export function prioritySkip(s: PrioritySuggestion, i: IssueFacts | undefined): string | null {
  const p = ticketProblem(i, s.ticket);
  if (p) return p;
  if (!i!.labels.includes(NEEDS_TRIAGE)) return `#${s.ticket} isn't ${NEEDS_TRIAGE}`;
  if (i!.labels.some((l) => l.startsWith('priority:'))) return `#${s.ticket} already has a priority`;
  if (byBot(i!.botComments, WATCH_MARK.priority)) return `#${s.ticket} already has a suggestion`;
  return null;
}

/** Why a gate ticket doesn't get `role:harness-developer`, or null when it does. */
export function gateSkip(g: Gate, i: IssueFacts | undefined): string | null {
  const p = ticketProblem(i, g.ticket);
  if (p) return p;
  if (i!.labels.some((l) => l.startsWith('role:'))) return `#${g.ticket} already has ${roleOf(i!.labels) ? `role:${roleOf(i!.labels)}` : 'role: labels'}`;
  if (isRequest(i!.labels)) return `#${g.ticket} is a change request`;
  return null;
}

/**
 * #637: the ticket a circle is merged into, by the duplicates' rule (Q5): the
 * tickets holding the Project Manager's answers, else all of them; of those,
 * the older (lower number).
 */
export function keeperOfAll(list: IssueFacts[]): number {
  const answered = list.filter((i) => i.pmComments);
  return Math.min(...(answered.length ? answered : list).map((i) => i.number));
}

/**
 * Why a proposed circle isn't merged, or null when it is (#637, Q21). The
 * model judges "one area"; this checks the rest against GitHub: every ticket
 * open, an issue and written by the Project Manager or chesamel-bot, all
 * opened within CIRCLE_DAYS of each other, none to close in progress or a
 * request, and the kept one chosen by the duplicates' rule. Any problem skips
 * the whole circle: never half merged.
 */
export function circleSkip(c: Circle, factsOf: (n: number) => IssueFacts | undefined): string | null {
  const ns = [c.keep, ...c.merge.map((m) => m.ticket)];
  const list: IssueFacts[] = [];
  for (const n of ns) {
    const f = factsOf(n);
    const p = ticketProblem(f, n);
    if (p) return p;
    list.push(f!);
  }
  if (list.length < CIRCLE_MIN) return `only ${list.length} tickets; a circle is ${CIRCLE_MIN} or more`;
  const times = list.map((i) => Date.parse(i.createdAt)).sort((a, b) => a - b);
  if (times.at(-1)! - times[0] > CIRCLE_DAYS * 86_400_000) return `opened more than ${CIRCLE_DAYS} days apart`;
  for (const m of c.merge) {
    const f = factsOf(m.ticket)!;
    if (f.labels.includes(IN_PROGRESS)) return `#${m.ticket} is in progress`;
    if (f.labels.includes(AWAITING_PM)) return `#${m.ticket} is ${AWAITING_PM} (#1225)`;
    if (isRequest(f.labels)) return `#${m.ticket} is a change request`;
  }
  const keeper = keeperOfAll(list);
  if (keeper !== c.keep) return `#${keeper} is the one to keep (${list.some((i) => i.pmComments) ? "it holds the Project Manager's answers" : 'the oldest'})`;
  return null;
}

/** Why a parked issue isn't promoted to `needs-triage`, or null when it is (#637, Q17). */
export function promoteSkip(i: IssueFacts): string | null {
  const p = ticketProblem(i, i.number);
  if (p) return p;
  if (!i.labels.includes(PARKED)) return `#${i.number} isn't ${PARKED}`;
  if (!i.labels.includes(PROMOTE_PRIORITY)) return `#${i.number} isn't ${PROMOTE_PRIORITY}: medium and low wait for the Project Manager`;
  return null;
}

/** The model's words, safe to post: no @mention pings anyone and no marker can be forged. */
export const safe = (t: string) => quietAllMentions(t.trim()).replace(/<!--/g, '&lt;!--');

export function duplicateComment(keep: number): string {
  return `${WATCH_MARK.duplicate}\nClosed by the Coordinator's watch as a duplicate of #${keep}, which is kept (#632: the ticket holding the Project Manager's answers, else the older one). Anything this one added is copied there. Reopen it if they differ.`;
}

export function keptComment(closed: number, adds: string): string {
  return `${WATCH_MARK.kept}\nThe Coordinator's watch closed #${closed} as a duplicate of this ticket (#632). What #${closed} adds:\n\n${safe(adds)}`;
}

export function priorityComment(s: PrioritySuggestion): string {
  return `${WATCH_MARK.priority}\nThe Coordinator's watch suggests \`priority:${s.priority}\` for this ticket (#632): ${safe(s.why)}\n\nA suggestion only: the label is the Project Manager's to add.`;
}

export function gateComment(why: string): string {
  return `${WATCH_MARK.gate}\nThe Coordinator's watch gave this gate ticket \`${HARNESS_ROLE}\` (#632, ADR-0013): ${safe(why)}`;
}

export function circleKeptComment(c: Circle): string {
  const others = c.merge.map((m) => `#${m.ticket}`).join(', ');
  return [
    `${WATCH_MARK.circle}\nThe Coordinator's watch found a possible circle (#637, ADR-0013 decision 11): ${c.merge.length + 1} open tickets on one area, **${safe(c.area)}**, opened within ${CIRCLE_DAYS} days. It merged ${others} into this ticket (the one holding the Project Manager's answers, else the oldest, as for duplicates), closed them, and labelled this one \`${CIRCLE}\`, so it is listed under Needs you on the status issue. Take \`${CIRCLE}\` off once you have looked at it.`,
    `Why one area: ${safe(c.why)}`,
    `What each closed ticket adds:\n\n${c.merge.map((m) => `- #${m.ticket}: ${safe(m.adds)}`).join('\n')}`,
  ].join('\n\n');
}

export function circleClosedComment(keep: number, area: string): string {
  return `${WATCH_MARK.circleClosed}\nClosed by the Coordinator's watch: this is one of ${CIRCLE_MIN} or more tickets on one area, ${safe(area)}, within ${CIRCLE_DAYS} days, a possible circle (#637, ADR-0013 decision 11). They are merged into #${keep}, labelled \`${CIRCLE}\`, and anything this one added is copied there. Reopen it if it differs.`;
}

export function promotedComment(): string {
  return `${WATCH_MARK.promoted}\nPromoted by the Coordinator's watch (#637, ADR-0013 decision 7): a \`${PARKED}\` item with \`${PROMOTE_PRIORITY}\` becomes \`needs-triage\`, so \`${PARKED}\` is off. It waits for a Decider sitting to settle it. Medium and low stay parked until the Project Manager picks one.`;
}

// ---------------------------------------------------------------- the watch-failed issue

type AlertCandidate = { number: number; user: { login: string } | null; labels: { name: string }[]; pull_request?: unknown };
export const isWatchAlert = (i: AlertCandidate) => !i.pull_request && i.user?.login === BOT && i.labels.some((l) => l.name === WATCH_FAILED);

/**
 * A cap or bad output adds `needs-human` to one `watch-failed` issue, opened
 * once, as Consolidation's alert (#323): a later failure comments on the
 * oldest open one and puts `needs-human` back on it.
 */
export function watchAlertPlan(open: AlertCandidate[], why: string, run: string): { kind: 'open'; title: string; body: string; labels: string[] } | { kind: 'comment'; number: number; body: string } {
  const issue = open.filter(isWatchAlert).sort((a, b) => a.number - b.number)[0];
  if (issue) return { kind: 'comment', number: issue.number, body: `@${PROJECT_MANAGER}, the Coordinator's watch failed again: ${why}\n\nRun: ${run}\n` };
  return {
    kind: 'open',
    title: "The Coordinator's watch failed",
    body: `@${PROJECT_MANAGER}, a run of the Coordinator's watch failed (#632): ${why}\n\nRun: ${run}\n\nNothing retries by itself: the next label change, merge or failed Role run starts another watch. Its stalls, merged tickets and promotions were still handled; only the model's part (duplicates, priorities, gate tickets, circles) was skipped. Close this when you are done; a later failure comments here.\n`,
    labels: [WATCH_FAILED, NEEDS_HUMAN],
  };
}
