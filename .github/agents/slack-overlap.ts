// Overlapping Slack requests (#964; ADR-0016 decision 35, Q29; the Project
// Manager's pre-settled Q39). When the Coordinator splits a confirmed Slack
// request, it also reads every other open confirmed Slack request
// (`overlapListing`, in its context file) and names each one touching the same
// page or component in `overlaps`:
//
// - `combine`: same Requester and neither request has started (Q39). The
//   request being split takes the other in: its tickets cover both Request
//   Summaries, its own summary lists both (`combinedState`), and the other
//   request and its unstarted Role tickets close as not planned;
// - `order`: anything else (Q39): the newer request (the higher number) is
//   built after the older, whichever is split first (`overlapPlan`);
// - `contradiction`: the two ask for different things on the same area. Only
//   with action `ask`: nothing is split, the Project Manager decides (decision 35).
//
// Both threads are told every time (decision 35). The apply step checks each
// overlap against GitHub again (`overlapPlan`) and stops with needs-human,
// never a guess, when Q39's rule no longer gives the Coordinator's outcome.
// Pure rules with no network, so tests/site-agents-slack-overlaps.spec.ts runs
// them on fixtures. Used by coordinator-context.ts, coordinator-rules.ts and
// coordinator-apply.ts.

import { SLACK_REQUEST, SLACK_REQUEST_AUTHOR } from './engine.ts';
import { ITEMS_MAX, SETTLED_MAX, ghSafe, slackSafe, type IntakeState } from './slack-summary.ts';
import { latePlan, type LateChild } from './slack-split.ts';

export const OVERLAP_OUTCOMES = ['combine', 'order', 'contradiction'] as const;
export type OverlapOutcome = (typeof OVERLAP_OUTCOMES)[number];

/** One other open Slack request the request being split overlaps. */
export interface Overlap {
  request: number;
  outcome: OverlapOutcome;
  /** The page or component both touch, in plain words for both threads ("the home page's hero"). */
  area: string;
}

export const MAX_OVERLAPS = 5;
export const AREA_MAX = 100;

/**
 * What is wrong with an answer's `overlaps`, if anything. Leaving it out is
 * fine. Only a Slack request's split mode takes it (`slack`): `combine` and
 * `order` with action `split`, `contradiction` with action `ask` (which then
 * goes to the Project Manager).
 */
export function overlapProblems(v: unknown, action: unknown, slack: boolean): string[] {
  if (v === undefined) return [];
  if (!slack) return ["only a Slack request's split takes overlaps"];
  if (!Array.isArray(v)) return ['overlaps must be a list'];
  const problems: string[] = [];
  if (v.length && action !== 'split' && action !== 'ask') problems.push(`${action} takes no overlaps`);
  if (v.length > MAX_OVERLAPS) problems.push(`at most ${MAX_OVERLAPS} overlaps`);
  const seen = new Set<number>();
  for (const [i, o] of v.entries()) {
    const at = `overlap ${i + 1}`;
    if (!o || typeof o !== 'object' || Array.isArray(o)) {
      problems.push(`${at} isn't an object`);
      continue;
    }
    const extra = Object.keys(o).filter((k) => !['request', 'outcome', 'area'].includes(k));
    if (extra.length) problems.push(`${at}: unknown fields ${extra.join(', ')}`);
    const { request, outcome, area } = o as Partial<Overlap>;
    if (typeof request !== 'number' || !Number.isInteger(request) || request < 1) problems.push(`${at}: request must be a whole number`);
    else if (seen.has(request)) problems.push(`${at}: #${request} listed twice`);
    else seen.add(request);
    if (!(OVERLAP_OUTCOMES as readonly unknown[]).includes(outcome)) problems.push(`${at}: outcome must be one of ${OVERLAP_OUTCOMES.join(', ')}`);
    else if (action === 'ask' && outcome !== 'contradiction') problems.push(`${at}: an ask carries only contradictions; combine or order the overlap in a split`);
    else if (action === 'split' && outcome === 'contradiction') problems.push(`${at}: a contradiction goes to the Project Manager as an ask, never a split (decision 35)`);
    if (typeof area !== 'string' || !area.trim() || area.length > AREA_MAX) problems.push(`${at}: area must be 1 to ${AREA_MAX} characters`);
  }
  return problems;
}

/** Started (#924's rule): no Role ticket yet, or every one open and none holding a slot or stopped, hasn't. */
export const notStarted = (children: LateChild[]) => !children.length || latePlan(children).do === 'rewrite';

/** Q39: two requests combine only when they have the same Requester and neither has started. */
export const mayCombine = (a: { user: string; children: LateChild[] }, b: { user: string; children: LateChild[] }) =>
  a.user === b.user && notStarted(a.children) && notStarted(b.children);

/** Another Slack request, as GitHub shows it when the apply step checks an overlap. */
export interface OtherRequest {
  number: number;
  open: boolean;
  author: string;
  labels: string[];
  /** Its Requester's Slack member ID, from its record; null when it has none. */
  user: string | null;
  stage: string | null;
  children: LateChild[];
}

/** Why another request can't be an overlap at all, or null when it can: open, a confirmed Slack request chesamel-records opened (#1247), and not this one. */
export function overlapIneligible(other: OtherRequest, self: number): string | null {
  if (other.number === self) return 'it is this request';
  if (!other.open) return 'it is closed';
  if (other.author !== SLACK_REQUEST_AUTHOR || !other.labels.includes(SLACK_REQUEST) || !other.user) return `it isn't a Slack request ${SLACK_REQUEST_AUTHOR} wrote`;
  if (other.stage !== 'confirmed') return "its Request Summary isn't confirmed yet";
  return null;
}

export type OverlapPlan =
  | { do: 'combine'; close: number[] }
  | { do: 'order'; blockers: number[]; hold: number[] }
  | { do: 'skip'; why: string }
  | { do: 'stop'; why: string };

/**
 * What the apply step does with one `combine` or `order` overlap, checked
 * against GitHub (Q39). A `combine` the rule no longer allows, or an `order`
 * where the rule says combine, stops the run: the tickets were written for the
 * other outcome. An `order` on a request that can't overlap is skipped and
 * named; a `combine` on one stops, since the tickets cover its work too.
 * An `order` builds the newer request (the higher number, opened later) after
 * the older, whichever is split first: the older other's open Role tickets
 * block the new tickets (`blockers`); a newer other's open tickets not started
 * yet wait for the new tickets instead (`hold`), and any it has already
 * started can't wait, so they block the new tickets.
 */
export function overlapPlan(o: { self: { number: number; user: string; children: LateChild[] }; other: OtherRequest; outcome: 'combine' | 'order' }): OverlapPlan {
  const why = overlapIneligible(o.other, o.self.number);
  if (why) return o.outcome === 'combine' ? { do: 'stop', why: `it was to combine #${o.other.number}, but ${why}` } : { do: 'skip', why };
  const combine = mayCombine(o.self, { user: o.other.user!, children: o.other.children });
  if (o.outcome === 'combine' && !combine)
    return { do: 'stop', why: `it was to combine #${o.other.number}, but Q39 combines only the same Requester's requests when neither has started, so one is built after the other instead` };
  if (o.outcome === 'order' && combine)
    return { do: 'stop', why: `it was to build one of it and #${o.other.number} after the other, but both are the same Requester's and neither has started, so Q39 combines them` };
  const open = o.other.children.filter((c) => c.open);
  if (o.outcome === 'combine') return { do: 'combine', close: open.map((c) => c.number) };
  if (o.other.number < o.self.number) return { do: 'order', blockers: open.map((c) => c.number), hold: [] };
  const unstarted = (c: LateChild) => notStarted([c]);
  return { do: 'order', blockers: open.filter((c) => !unstarted(c)).map((c) => c.number), hold: open.filter(unstarted).map((c) => c.number) };
}

/**
 * The state of the request being split once it takes the other in: both
 * Request Summaries' items and settled answers, and what made either wait
 * (`strict`, with the other's own gate reasons, so the stricter rule wins,
 * decision 24). An item already there (a re-run of a split that stopped
 * part-way) isn't added twice. Too many items for one Request Summary is a problem.
 */
export function combinedState(self: IntakeState, other: IntakeState, otherWaits: readonly string[] = []): { ok: true; state: IntakeState } | { ok: false; why: string } {
  const key = (i: { page: string; change: string; same: string }) => JSON.stringify([i.page, i.change, i.same]);
  const have = new Set(self.items.map(key));
  const items = [...self.items, ...other.items.filter((i) => !have.has(key(i)))];
  if (items.length > ITEMS_MAX) return { ok: false, why: `the two Request Summaries list ${items.length} changes together, more than the ${ITEMS_MAX} one may hold` };
  const settled = [...new Set([...(self.settled ?? []), ...(other.settled ?? [])])].slice(0, SETTLED_MAX);
  const strict = [...new Set([...(self.strict ?? []), ...(other.strict ?? []), ...otherWaits])];
  return { ok: true, state: { ...self, items, ...(settled.length ? { settled } : {}), ...(strict.length ? { strict } : {}) } };
}

// ---------------------------------------------------------------- what each side is told

/** The thread of the request being split. `selfFirst`: on an order, this request is built first. */
export function overlapSelfText(outcome: OverlapOutcome, area: string, selfFirst = false): string {
  const a = slackSafe(area);
  if (outcome === 'combine') return `Your other request also changes ${a}, so the two are combined and built together here.`;
  if (outcome === 'order') return selfFirst ? `Another request also changes ${a}, so it is built after this one.` : `Another request also changes ${a}, so this one is built after it.`;
  return `Another request asks for something different on ${a}, so the Project Manager decides first. You will hear here once they have answered.`;
}

/** The other request's thread. `link`: the split request's thread, where a combined request carries on. */
export function overlapOtherText(outcome: OverlapOutcome, area: string, link: string | null = null, selfFirst = false): string {
  const a = slackSafe(area);
  if (outcome === 'combine') return `Your other request also changes ${a}, so the two are combined and carry on in its thread${link ? `: ${link}` : '.'}`;
  if (outcome === 'order') return selfFirst ? `Another request also changes ${a}, so this one is built after it.` : `Another request also changes ${a}, so it is built after this one.`;
  return `Another request asks for something different on ${a}. The Project Manager decides how the two fit together; you will hear here if it changes this request.`;
}

/** The marker on the comment that tells another request of an overlap, one per pair and outcome (a contradiction the Project Manager settles is told again). */
export const overlapRequestMark = (self: number, outcome: OverlapOutcome) => `<!-- coordinator: slack-overlap #${self} ${outcome} -->`;

/** The comment on the other request (and, for a combine, on each of its Role tickets that close). */
export function overlapRequestComment(outcome: OverlapOutcome, self: number, area: string, opened: number[] = [], selfFirst = false): string {
  const list = opened.map((n) => `#${n}`).join(', ');
  const what =
    outcome === 'combine'
      ? `Combined into Slack request #${self}: the same Requester's, on the same area, and neither had started (ADR-0016 decision 35, Q39). This closes as not planned; ${opened.length ? list : `#${self}`} build${opened.length === 1 ? 's' : ''} both.`
      : outcome === 'order'
        ? selfFirst
          ? `Slack request #${self}, opened earlier, also changes this area, so this request's tickets not started yet are built after its tickets (ADR-0016 decision 35, Q39)${opened.length ? `: ${list}` : ''}.`
          : `Slack request #${self} also changes this area, so its tickets are built after this request's (ADR-0016 decision 35, Q39)${opened.length ? `: ${list}` : ''}.`
        : `Slack request #${self} asks for something different on the same area, so it waits for the Project Manager (ADR-0016 decision 35).`;
  return `${overlapRequestMark(self, outcome)}\n${what} Area: ${ghSafe(area)}. Its thread was told.`;
}

/** The lines the split's or ask's comment adds about its overlaps. */
export function overlapLines(done: { request: number; outcome: OverlapOutcome; area: string; selfFirst?: boolean }[], skipped: { request: number; why: string }[]): string[] {
  const verb = (d: { outcome: OverlapOutcome; selfFirst?: boolean }) =>
    d.outcome === 'combine'
      ? 'combined into this request'
      : d.outcome === 'contradiction'
        ? 'asks for something different: the Project Manager decides'
        : d.selfFirst
          ? 'built after these tickets; its tickets not started yet wait for them'
          : 'built first; these tickets wait for it';
  return [...done.map((d) => `- Overlaps Slack request #${d.request} (${ghSafe(d.area)}): ${verb(d)}.`), ...skipped.map((s) => `- Overlap with #${s.request} not acted on: ${s.why}.`)];
}

// ---------------------------------------------------------------- the context file

/** One other open confirmed Slack request, for the context file. */
export interface ListedRequest {
  number: number;
  name: string;
  user: string;
  state: IntakeState;
  children: (LateChild & { title: string; role: string | null })[];
}

/**
 * The context file's section listing every other open confirmed Slack
 * request, with whether Q39 lets it combine with this one, so the
 * Coordinator writes its tickets for the outcome the apply step will check.
 */
export function overlapListing(self: { number: number; user: string; children: LateChild[] }, others: ListedRequest[]): string {
  const head = `## Other open Slack requests (#964, ADR-0016 decision 35, Q39)`;
  const list = others.filter((o) => o.number !== self.number).sort((a, b) => a.number - b.number);
  if (!list.length) return `${head}\n\nNone: no other Slack request is confirmed and open, so leave \`overlaps\` out.`;
  const blocks = list.map((o) => {
    const combine = mayCombine(self, { user: o.user, children: o.children });
    const items = o.state.items.map((i) => `  - ${ghSafe(i.page)}: ${ghSafe(i.change)} (stays the same: ${ghSafe(i.same)})`);
    const tickets = o.children.length
      ? o.children.map((c) => `  - #${c.number}: ${ghSafe(c.title)}. Role: ${c.role ?? 'none'}. ${c.open ? 'Open' : 'Closed'}. Labels: ${c.labels.join(', ') || 'none'}.`)
      : ['  - None yet.'];
    return [
      `### Slack request #${o.number}, from ${ghSafe(o.name)}`,
      `Same Requester as this request: ${o.user === self.user ? 'yes' : 'no'}. Started: ${notStarted(o.children) ? 'no' : 'yes'}. If it overlaps, Q39 says: **${combine ? 'combine' : 'order'}**.`,
      `- Its confirmed Request Summary:`,
      ...items,
      `- Its Role tickets:`,
      ...tickets,
    ].join('\n');
  });
  return [head, `This request has ${notStarted(self.children) ? 'not started' : 'started'}.`, ...blocks].join('\n\n');
}
