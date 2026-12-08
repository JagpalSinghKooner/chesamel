// Urgent Slack breakages (#965; ADR-0016 decision 36, Q30). When the
// Coordinator splits a confirmed Slack request it judges whether the request
// is urgent: the site broken, something legal, or the business losing work or
// money, never the word "urgent" alone, and a typo never is. An urgent split
// carries `urgent: { why }`: the apply step opens every Role ticket with
// `priority:high`, so the dispatcher starts it first (#631), and pings the
// Project Manager in #web-pm (channels.json) through slack.ts.
// Pure rules with no network, so tests/site-agents-slack-urgent.spec.ts runs
// them on fixtures. Used by coordinator-rules.ts and coordinator-apply.ts.

import type { Channel, Person } from './slack-intake.ts';
import { PRIORITIES } from './engine.ts';
import { PM_KIND, slackSafe } from './slack-summary.ts';

/** The label every Role ticket of an urgent request opens with (engine.ts PRIORITIES). */
export const URGENT_PRIORITY = PRIORITIES[0];
export const URGENT_WHY_MAX = 300;

export interface Urgent {
  /** Plain words for the Project Manager: what is broken, legal or losing business. */
  why: string;
}

/**
 * The marker on the request's comment once the Project Manager was pinged
 * (the Project Manager, 8 Dec 2026: "ping at once"): the first urgent judgement,
 * at intake, in the grilling or at the split, pings once per request; later
 * runs see it and the split sends only a short note.
 */
export const URGENT_MARK = '<!-- coordinator: slack-urgent-pinged -->';

/**
 * What is wrong with an answer's `urgent`, if anything. Leaving it out is
 * fine. A Slack request's split (`slackSplit`) takes it, and since the Project
 * Manager's "ping at once" (8 Dec 2026) so does an intake that is a request
 * (`intakeRequest`), so the ping goes out while it is still being clarified.
 */
export function urgentProblems(v: unknown, action: unknown, slackSplit: boolean, intakeRequest = false): string[] {
  if (v === undefined) return [];
  if (!(slackSplit && action === 'split') && !(action === 'intake' && intakeRequest)) return ["only a Slack request's split or an intake that is a request takes urgent"];
  if (!v || typeof v !== 'object' || Array.isArray(v)) return ['urgent must be an object'];
  const problems: string[] = [];
  const extra = Object.keys(v).filter((k) => k !== 'why');
  if (extra.length) problems.push(`urgent: unknown fields ${extra.join(', ')}`);
  const { why } = v as Partial<Urgent>;
  if (typeof why !== 'string' || !why.trim() || why.length > URGENT_WHY_MAX) problems.push(`urgent: why must be 1 to ${URGENT_WHY_MAX} characters`);
  return problems;
}

/** The Project Manager's channel (`kind: project-manager` in channels.json), or null. */
export const pmChannel = (channels: Channel[]) => channels.find((c) => c.kind === 'project-manager') ?? null;

/** The Project Manager's Slack member ID (`kind: Project Manager` in people.json), or null. */
export const pmSlackId = (people: Person[]) => people.find((p) => p.kind === PM_KIND)?.slack ?? null;

/** The ping in #web-pm: @mentions the Project Manager, says why it is urgent and links the request. */
export function urgentPing(o: { request: number; name: string; channel: string; why: string; link: string; pm: string | null; count: number; waits: boolean }): string {
  const who = o.pm ? `<@${o.pm}> ` : '';
  const tickets = o.count === 1 ? 'Its one ticket is high priority, so it starts first.' : `Its ${o.count} tickets are high priority, so they start first.`;
  const wait = o.waits ? ' It also waits for your go-ahead before work starts.' : '';
  return `${who}Urgent request from ${slackSafe(o.name)} in #${o.channel}: ${slackSafe(o.why)} ${tickets}${wait} ${o.link}`;
}

/**
 * The first ping, while the request is still being clarified (the Project
 * Manager, 8 Dec 2026: "ping at once"): @mentions them, says why and links the request.
 */
export function urgentEarlyPing(o: { name: string; channel: string; why: string; link: string; pm: string | null }): string {
  const who = o.pm ? `<@${o.pm}> ` : '';
  return `${who}Urgent request from ${slackSafe(o.name)} in #${o.channel}: ${slackSafe(o.why)} I'm still clarifying it with them; its tickets will open with high priority. ${o.link}`;
}

/** The short second note when an already-pinged request's tickets open, naming no one. */
export function urgentOpenedNote(o: { count: number; waits: boolean; link: string }): string {
  const tickets = o.count === 1 ? 'one ticket with high priority, so it starts first.' : `${o.count} tickets with high priority, so they start first.`;
  const wait = o.waits ? ' It also waits for your go-ahead before work starts.' : '';
  return `The urgent request ${o.link} is now ${tickets}${wait}`;
}
