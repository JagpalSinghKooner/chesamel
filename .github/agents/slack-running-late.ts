// Running late (#967, ADR-0016 decision 39, Q33; Q41 on #18's follow-ups):
// when a Slack request's work is paused more than about 30 minutes, its thread
// is told "Running late, picking this up again around <time>", and told again
// when it resumes. Pure rules with no network, so
// tests/site-agents-slack-running-late.spec.ts runs them on fixtures; the
// network half is in slack-due.ts, which runs on every dispatcher run and every
// Coordinator watch, with no `cron:` line.
//
// What counts as late (Q41, the Project Manager, 8 Dec 2026): only
// - a usage-limit or GitHub API-limit wait (usage-limit.ts's wait comment, on
//   the request, one of its Role tickets or their pull requests), which knows
//   when the run starts again;
// - an open `paused` issue, and an open `production-red` issue, while the
//   request has work to run (an open Role ticket waiting on no one).
// Waiting for a slot or for a person never counts.
//
// About 30 minutes: a wait counts at once when it lasts longer than that (it
// knows its end); a pause or production-red once it has held for that long.
// Once the thread has been told, anything still holding the work keeps it
// late, so a short gap never sends "resumed" then "late" again.
//
// The record keeps what the thread was told in one marker line, written just
// before the intake state section, which withState() keeps.

import { BOT, PAUSED, PRODUCTION_RED } from "./engine.ts";
import { WAIT_MARK } from "./usage-limit.ts";

export const LATE_AFTER_MS = 30 * 60 * 1000;

export const RESUMED_TEXT = "Picking this up again now.";

/** The thread's message; `until` (ISO) is shown in each reader's own time, with UTC as Slack's fallback. */
export function lateText(until: string | null): string {
  if (!until)
    return "Running late: this is on hold for now, and I'll say here when it picks up again.";
  const at = new Date(until);
  const unix = Math.floor(at.getTime() / 1000);
  const utc = at.toISOString().slice(11, 16);
  return `Running late, picking this up again around <!date^${unix}^{time}|${utc} UTC>.`;
}

type Comment = {
  user: { login: string } | null;
  body: string | null;
  created_at: string;
};

const RUNS_AGAIN = /runs again at (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC/;

/** A wait comment by chesamel-bot (usage-limit.ts waitComment): when the wait began and when the run starts again. */
export function waitOf(c: Comment): { since: string; until: string } | null {
  if (c.user?.login !== BOT || !(c.body ?? "").startsWith(WAIT_MARK))
    return null;
  const m = (c.body ?? "").match(RUNS_AGAIN);
  if (!m) return null;
  const until = Date.parse(`${m[1]}T${m[2]}:00Z`);
  if (Number.isNaN(until) || Number.isNaN(Date.parse(c.created_at)))
    return null;
  return { since: c.created_at, until: new Date(until).toISOString() };
}

export type LateCause = {
  why: "limit" | typeof PAUSED | typeof PRODUCTION_RED;
  until: string | null;
};

/**
 * What holds a request's work at `now`. `waits`: the wait comments read
 * (waitOf); `paused`, `red`: since when an open `paused` or `production-red`
 * issue has held the queue (ISO), or null; `working`: the request has an open
 * Role ticket waiting on no one; `told`: its thread was already told it is late.
 */
export function lateCauses(o: {
  waits: { since: string; until: string }[];
  paused: string | null;
  red: string | null;
  working: boolean;
  told: boolean;
  now: Date;
}): LateCause[] {
  const now = o.now.getTime();
  const out: LateCause[] = [];
  for (const w of o.waits) {
    const until = Date.parse(w.until);
    if (until <= now) continue;
    if (o.told || until - Date.parse(w.since) > LATE_AFTER_MS)
      out.push({ why: "limit", until: w.until });
  }
  if (o.working) {
    for (const [why, since] of [
      [PAUSED, o.paused],
      [PRODUCTION_RED, o.red],
    ] as const) {
      if (since && (o.told || now - Date.parse(since) >= LATE_AFTER_MS))
        out.push({ why, until: null });
    }
  }
  return out;
}

export type LateMark = { until: string | null };
export type LateStep =
  | { do: "none" }
  | { do: "late"; until: string | null; text: string }
  | { do: "resumed"; text: string }
  | { do: "clear" };

/**
 * What to tell the thread: `late` the first time, and again when the time it
 * was told changes; `resumed` once nothing holds it. The time is the latest of
 * the waits, or none when a pause or production-red holds it too. When it
 * now waits on a person instead (every open Role ticket `needs-info` or
 * `needs-human`, a failed wait included), it hasn't resumed: the mark only
 * comes off (`clear`), and slack-progress.ts tells the thread about the wait.
 */
export function lateStep(o: {
  causes: LateCause[];
  told: LateMark | null;
  onPerson?: boolean;
}): LateStep {
  if (!o.causes.length)
    return !o.told
      ? { do: "none" }
      : o.onPerson
        ? { do: "clear" }
        : { do: "resumed", text: RESUMED_TEXT };
  const until = o.causes.some((c) => !c.until)
    ? null
    : o.causes
        .map((c) => c.until!)
        .sort()
        .pop()!;
  if (o.told && o.told.until === until) return { do: "none" };
  return { do: "late", until, text: lateText(until) };
}

const LATE_LINE = /^<!-- slack-running-late: (\{.*\}) -->\n?/m;
const STATE_LINE = /^<!-- slack-intake-state: /m;

/** What the record says its thread was told, or null when it isn't late. */
export function parseLate(body: string | null | undefined): LateMark | null {
  const m = (body ?? "").match(LATE_LINE);
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]) as { until?: unknown };
    if (v.until === null) return { until: null };
    if (typeof v.until === "string" && !Number.isNaN(Date.parse(v.until)))
      return { until: v.until };
  } catch {}
  return null;
}

/** The body with its running-late line replaced, added just before the intake state, or (null) taken off. */
export function withLate(body: string, mark: LateMark | null): string {
  const text = body.replace(/\r\n/g, "\n").replace(LATE_LINE, "");
  if (!mark) return text;
  const line = `<!-- slack-running-late: ${JSON.stringify({ until: mark.until })} -->\n`;
  const at = text.search(STATE_LINE);
  return at < 0
    ? `${text.replace(/\n*$/, "\n\n")}${line}`
    : `${text.slice(0, at)}${line}${text.slice(at)}`;
}
