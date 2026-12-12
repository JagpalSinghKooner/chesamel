// The watchdog for a silent queue (#1295, ADR-0020, the #1235 grill's
// decision 8), as pure rules with no network, so
// tests/site-agents-watchdog.spec.ts runs them on fixtures. health.ts, run by
// dispatcher.yml's `health` job (no model), makes the reads and calls them.
//
// The Slack relay Worker's own Cloudflare timer sends `repository_dispatch`
// kind `health` every 30 minutes (worker/src/relay.ts scheduled(); never
// GitHub's `schedule`, which drops most runs, #265). Each check:
//
// 1. finds a stall (findStalls): a lane with a free slot and an unblocked
//    `ready-for-agent` ticket (plan() would start one) while no Role run has
//    started for 30 minutes; or a ticket `in-progress` while no Role run has
//    finished for 3 hours. Never while a `paused`, `breaker` or
//    `production-red` issue is open, or a usage or API limit wait is queued
//    or sleeping;
// 2. on a new stall pokes the fill once (kind `freed`, as chesamel-bot); still
//    a stall on the next check, posts once in #web-pm naming the lane and
//    since when; nothing more until the stall ends and begins again
//    (healthStep). The state between checks is kept in the Actions cache.

import { BOT, BREAKER, IN_PROGRESS, PAUSED, PRODUCTION_RED, laneOf, plan, roleTitle, type Lane, type Payload, type Ticket } from './engine.ts';
import { REFRESH_RUN, SLOT_ROLES } from './watch-rules.ts';

/** The kind the Worker's timer sends (worker/src/relay.ts HEALTH_KIND, kept equal by the spec). */
export const HEALTH_KIND = 'health';
/** A failed canary (#1290) or #1292's circuit breaker holds the queue with an open issue labelled this (engine.ts). */
export { BREAKER };
/** The labels whose open issue holds the queue on purpose: no stall while one is open. */
export const HOLD_LABELS = [PAUSED, BREAKER, PRODUCTION_RED] as const;
/** Shape 1: no Role run started for this long, with a free slot and a ready ticket. */
export const START_STALL_MINUTES = 30;
/** Shape 2: no Role run finished for this long, with a ticket in progress. */
export const FINISH_STALL_HOURS = 3;
/** usage-limit-wait.yml's run-name starts with this (#322, #435: the usage limit and GitHub's API limit alike). */
const LIMIT_WAIT_RUN = 'Usage limit wait: ';

/** One run of a Role workflow or of usage-limit-wait.yml, as health.ts reads it. */
export interface HealthRun {
  title: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * A Role run: a builder's or the Designer's run on a ticket (`<Role>: <mode> #<n>`,
 * the Roles whose runs hold a slot), or a Coordinator `refresh`, which holds
 * its stale ticket's slot (#633). A Coordinator `watch`, `split` or `check`
 * works no queued ticket, so it never hides a stall.
 */
export function isRoleRun(title: string): boolean {
  const names = SLOT_ROLES.map(roleTitle).join('|');
  return new RegExp(`^(?:(?:${names}): [a-z-]+|${REFRESH_RUN}) #\\d+$`).test(title);
}

export interface HealthFacts {
  /** Open issues carrying a hold label (HOLD_LABELS); pull requests left out. */
  holds: { number: number; labels: string[] }[];
  /** The open `ready-for-agent`, `in-progress` and `awaiting-pm` tickets, blockers read as the fill reads them (readNeededBlockers). */
  tickets: Ticket[];
  /** The active workflow files, for plan(). */
  workflows: Set<string>;
  /** Recent runs of the Role workflows and of usage-limit-wait.yml. */
  runs: HealthRun[];
  now: Date;
}

export interface Stall {
  /** `start`: a free slot and a ready ticket, nothing started. `finish`: a ticket in progress, nothing finished. */
  shape: 'start' | 'finish';
  lane: Lane;
  tickets: number[];
  /** The last Role run's start (`start`) or finish (`finish`); null when none is on record. */
  since: string | null;
}

const newest = (times: string[]) => (times.length ? [...times].sort().at(-1)! : null);

/** The stalls this check finds, or none and why. */
export function findStalls(f: HealthFacts): { stalls: Stall[]; why: string } {
  const hold = f.holds.find((i) => i.labels.some((l) => (HOLD_LABELS as readonly string[]).includes(l)));
  if (hold) return { stalls: [], why: `#${hold.number} (${hold.labels.filter((l) => (HOLD_LABELS as readonly string[]).includes(l)).join(', ')}) holds the queue on purpose` };
  const wait = f.runs.find((r) => r.title.startsWith(LIMIT_WAIT_RUN) && r.status !== 'completed');
  if (wait) return { stalls: [], why: `a run waits for the usage or API limit (${wait.title}, ${wait.status})` };

  const roleRuns = f.runs.filter((r) => isRoleRun(r.title));
  const now = f.now.getTime();
  const stalls: Stall[] = [];

  // Shape 1: plan() would start a ticket (a free slot in its lane, unblocked), yet nothing started.
  const lastStart = newest(roleRuns.map((r) => r.createdAt));
  if (lastStart === null || now - Date.parse(lastStart) >= START_STALL_MINUTES * 60_000) {
    const p = plan(f.tickets, f.workflows);
    const lanes = new Map<Lane, number[]>();
    for (const s of p.start) {
      const t = f.tickets.find((x) => x.number === s.ticket)!;
      const lane = laneOf(t.labels);
      lanes.set(lane, [...(lanes.get(lane) ?? []), s.ticket]);
    }
    for (const [lane, tickets] of lanes) stalls.push({ shape: 'start', lane, tickets, since: lastStart });
  }

  // Shape 2: a ticket in progress, and no Role run finished for 3 hours. A Role
  // run still running (capped at 120 minutes) is work going on, so its start counts as a finish.
  const lastFinish = newest([
    ...roleRuns.filter((r) => r.status === 'completed').map((r) => r.updatedAt),
    ...roleRuns.filter((r) => r.status === 'in_progress').map((r) => r.createdAt),
  ]);
  if (lastFinish === null || now - Date.parse(lastFinish) >= FINISH_STALL_HOURS * 3_600_000) {
    const lanes = new Map<Lane, number[]>();
    for (const t of f.tickets.filter((x) => x.open && x.labels.includes(IN_PROGRESS)).sort((a, b) => a.number - b.number)) {
      const lane = laneOf(t.labels);
      lanes.set(lane, [...(lanes.get(lane) ?? []), t.number]);
    }
    for (const [lane, tickets] of lanes) stalls.push({ shape: 'finish', lane, tickets, since: lastFinish });
  }
  return { stalls, why: stalls.length ? `${stalls.length} stall${stalls.length === 1 ? '' : 's'}` : 'no stall' };
}

/** What the watchdog remembers between checks (the Actions cache): when it first saw this stall, and whether it posted. */
export interface HealthState {
  /** When this stall was first seen, and the fill poked. */
  poked: string;
  posted: boolean;
}

/** The stored state, or null for none, a broken file or a missing one (the next stall then pokes first). */
export function readState(text: string | null | undefined): HealthState | null {
  try {
    const s = JSON.parse(text ?? '') as Partial<HealthState> | null;
    if (!s || typeof s.poked !== 'string' || Number.isNaN(Date.parse(s.poked)) || typeof s.posted !== 'boolean') return null;
    return { poked: s.poked, posted: s.posted };
  } catch {
    return null;
  }
}

export type HealthAction = 'none' | 'poke' | 'post';

/**
 * One check's step: a new stall pokes the fill; the same stall on the next
 * check posts once; after that nothing, until a check finds no stall (the
 * state clears) and a later one finds a stall again. Any stall continuing
 * counts as the same stall, whichever lane or shape.
 */
export function healthStep(state: HealthState | null, stalls: Stall[], now: Date): { action: HealthAction; state: HealthState | null; why: string } {
  if (!stalls.length) return { action: 'none', state: null, why: state ? 'the stall ended' : 'no stall' };
  if (!state) return { action: 'poke', state: { poked: now.toISOString(), posted: false }, why: 'a new stall: the fill is poked once' };
  if (!state.posted) return { action: 'post', state: { ...state, posted: true }, why: 'still a stall after the poke: #web-pm is told once' };
  return { action: 'none', state, why: '#web-pm was already told about this stall' };
}

/** The poke: the fill runs again, as after any freed slot. chesamel-bot sends it (health.ts). */
export function freedPayload(stalls: Stall[]): Payload {
  const where = [...new Set(stalls.map((s) => laneName(s.lane)))].join(' and ');
  return { kind: 'freed', ticket: null, actor: BOT, message: `watchdog (#1295): the ${where} looks stuck, so the fill runs again` };
}

const laneName = (lane: Lane) => (lane === 'harness' ? 'Harness lane' : 'Site lane');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** `10 Dec 01:30 UTC`. */
export function when(iso: string): string {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
}

const list = (ns: number[]) => ns.map((n) => `#${n}`).join(', ');

/** One line per stall: which lane, what, since when. */
function stallLine(s: Stall): string {
  const since = s.since ? `since ${when(s.since)}` : 'with no Role run on record';
  return s.shape === 'start'
    ? `• ${laneName(s.lane)}: a free slot and ${list(s.tickets)} ready, but no Role run has started ${since}.`
    : `• ${laneName(s.lane)}: ${list(s.tickets)} in progress, but no Role run has finished ${since}.`;
}

/** The one #web-pm message for a stall still there after the poke. */
export function stallText(stalls: Stall[], o: { pokedAt: string; runUrl: string }): string {
  return [
    'Watchdog: the queue looks stuck.',
    ...stalls.map(stallLine),
    `The fill was poked at ${when(o.pokedAt)} and nothing changed. No more posts about this until it clears. <${o.runUrl}|The check>`,
  ].join('\n');
}
