// The steps a Coordinator apply has already done on a Slack request, kept in
// one marker on the first line of the request's body, so a run that stopped
// halfway (a refused Slack or GitHub call) and is run again finishes the work
// instead of doing it twice:
//
// - `move` (#927): a request reposted in its strictest channel. Once the
//   repost is made it is never made again; the attachments, the why in the new
//   thread, the old thread's "Moved to …" and the moved comment each run once.
// - `late` (#947): a confirmed late change's split. Its plan is kept as first
//   worked out, the tickets it opens as each is made, and each later step once;
//   the request's `late` state is cleared only once the split finishes.
//
// Only the first line counts: the Requester's words sit lower down in the
// body, so they can never forge it. Pure: no GitHub or Slack calls.

import type { LatePlan } from './slack-split.ts';

export const MOVE_STEPS = ['reposting', 'repost', 'files', 'ask-files', 'why', 'old', 'comment'] as const;
export type MoveStep = (typeof MOVE_STEPS)[number];

export interface MoveSteps {
  done: MoveStep[];
  /** What the attachments' copy did, for the moved comment. */
  copy?: { copied: string[]; failed: { file: string; why: string }[] };
}

export const LATE_STEPS = ['closed', 'held', 'comment'] as const;
export type LateStep = (typeof LATE_STEPS)[number];

export interface LateSteps {
  /** The Request Summary being split, so a marker left by an older late change never counts. */
  n: number;
  /** latePlan() as first worked out, from the request's tickets before the split touched them. */
  plan: LatePlan;
  /** Tickets an attempt opened, kept as each is made, until the whole set is opened. */
  made: number[];
  /** The whole set, once opened, with its lines for the request's comment. */
  opened?: number[];
  lines?: string[];
  /** Old tickets told what replaced them (a rewrite). */
  told?: number[];
  /** Open tickets not started that a stricter change put behind the go-ahead. */
  held?: number[];
  done: LateStep[];
}

export interface ApplySteps {
  move?: MoveSteps;
  late?: LateSteps;
  /** A marker is there but doesn't read (a hand edit, a newer step): a run stops rather than redo what it may have done. */
  unreadable?: true;
}

const MARK = /^<!-- apply-steps: (\{.*\}) -->$/;
const json = (v: unknown) =>
  JSON.stringify(v)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/-/g, '\\u002d');

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string');

function readMove(v: unknown): MoveSteps | null {
  if (!v || typeof v !== 'object') return null;
  const m = v as Partial<MoveSteps>;
  if (!Array.isArray(m.done) || !m.done.every((s) => MOVE_STEPS.includes(s))) return null;
  const c = m.copy;
  if (c !== undefined) {
    if (!c || !strings(c.copied) || !Array.isArray(c.failed)) return null;
    if (!c.failed.every((f) => f && typeof f.file === 'string' && typeof f.why === 'string')) return null;
  }
  return { done: [...m.done], ...(c ? { copy: { copied: [...c.copied], failed: c.failed.map((f) => ({ file: f.file, why: f.why })) } } : {}) };
}

const numbers = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => Number.isInteger(n) && n > 0);

function readPlan(v: unknown): LatePlan | null {
  const p = v as Record<string, unknown> | null;
  if (p?.do === 'rewrite' && numbers(p.close)) return { do: 'rewrite', close: [...p.close] };
  if (p?.do === 'add' && numbers(p.blockers) && numbers(p.waiting)) return { do: 'add', blockers: [...p.blockers], waiting: [...p.waiting] };
  return null;
}

function readLate(v: unknown): LateSteps | null {
  if (!v || typeof v !== 'object') return null;
  const l = v as Record<string, unknown>;
  const plan = readPlan(l.plan);
  if (!Number.isInteger(l.n) || (l.n as number) < 1 || !plan || !numbers(l.made)) return null;
  if (!Array.isArray(l.done) || !l.done.every((s) => LATE_STEPS.includes(s))) return null;
  if (l.opened !== undefined && (!numbers(l.opened) || !strings(l.lines))) return null;
  if (l.held !== undefined && !numbers(l.held)) return null;
  if (l.told !== undefined && !numbers(l.told)) return null;
  return {
    n: l.n as number,
    plan,
    made: [...l.made],
    ...(l.opened ? { opened: [...(l.opened as number[])], lines: [...(l.lines as string[])] } : {}),
    ...(l.told ? { told: [...(l.told as number[])] } : {}),
    ...(l.held ? { held: [...(l.held as number[])] } : {}),
    done: [...(l.done as LateStep[])],
  };
}

/** The steps kept on a body's first line: nothing done when there is no marker, `unreadable` when it doesn't read. */
export function readSteps(body: string | null | undefined): ApplySteps {
  const m = (body ?? '').replace(/\r\n/g, '\n').split('\n')[0].match(MARK);
  if (!m) return {};
  let q: Record<string, unknown>;
  try {
    q = JSON.parse(m[1]);
  } catch {
    return { unreadable: true };
  }
  const move = q.move === undefined ? null : readMove(q.move);
  const late = q.late === undefined ? null : readLate(q.late);
  if ((q.move !== undefined && !move) || (q.late !== undefined && !late)) return { unreadable: true };
  return { ...(move ? { move } : {}), ...(late ? { late } : {}) };
}

/** The body with its marker replaced (or added as its first line); no marker when nothing is kept. */
export function withSteps(body: string, steps: ApplySteps): string {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const rest = MARK.test(lines[0]) ? lines.slice(1).join('\n') : lines.join('\n');
  const kept = Object.fromEntries(Object.entries(steps).filter(([k, v]) => v !== undefined && k !== 'unreadable'));
  return Object.keys(kept).length ? `<!-- apply-steps: ${json(kept)} -->\n${rest}` : rest;
}
