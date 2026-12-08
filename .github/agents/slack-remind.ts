// Slack intake (d) (#923, part (d) of #18; ADR-0016 decisions 22 and 26):
// the 24-hour reminder and the 5-day close of a Request Summary with no
// answer. Pure rules with no network, so tests/site-agents-slack-remind.spec.ts
// runs them on fixtures. Used by slack-due.ts, which runs on every dispatcher
// run and every Coordinator watch (Q3 on #18): plain calendar time, no
// working days or holidays, and no `cron:` line of its own.
//
// The clock is the current Request Summary's: it starts when summary `n` is
// posted (the state's `at`, written by coordinator-apply.ts), and a revised
// summary starts it again. Only a summary waiting for its buttons (stage
// `summary`) is ever reminded or closed: a question, an Add something (#961)
// waiting for its reply, a confirmed, cancelled or closed request never is.

import { summaryMessage, type IntakeState, type SummaryItem } from './slack-summary.ts';

export const HOUR_MS = 60 * 60 * 1000;
/** Decision 22: one reminder after 24 hours. */
export const REMIND_AFTER_MS = 24 * HOUR_MS;
/** Decision 22: closed after 5 days. */
export const CLOSE_AFTER_MS = 5 * 24 * HOUR_MS;

/**
 * What is due on one request, at `now`:
 * - `remind`: summary `n` has waited 24 hours with no reminder yet;
 * - `close`: it has waited 5 days and its reminder went out. A reminder that
 *   never went out (the checks didn't run, or Slack refused it) is sent first,
 *   so a stand-in always gets their chance before a close;
 * - `none`: anything else, including a summary with no `at` (posted before
 *   #923), which is never reminded or closed by this rule.
 */
export type DueStep = { do: 'none'; why: string } | { do: 'remind' } | { do: 'close' } | { do: 'drop' };

/**
 * #924: a late change's summary (the state's `late`) is reminded the same
 * way, but at 5 days only the change is dropped (`drop`): the request keeps
 * the summary confirmed before it and its Role tickets carry on.
 */
export function dueStep(s: IntakeState | null, now: Date): DueStep {
  if (!s) return { do: 'none', why: 'not taken in yet' };
  if (s.stage !== 'summary') return { do: 'none', why: `stage ${s.stage}, not a Request Summary waiting for its buttons` };
  const at = s.at ? Date.parse(s.at) : NaN;
  if (Number.isNaN(at)) return { do: 'none', why: `Request Summary ${s.n} has no posting time (posted before #923)` };
  const waited = now.getTime() - at;
  if (waited >= CLOSE_AFTER_MS && s.reminded) return s.late && s.prior ? { do: 'drop' } : { do: 'close' };
  if (waited >= REMIND_AFTER_MS && !s.reminded) return { do: 'remind' };
  return { do: 'none', why: s.reminded ? 'reminded, not yet 5 days' : 'not yet 24 hours' };
}

/** The reminder's first line, then the summary again with the same three buttons (decision 22; #961's one set, Q36). */
export const REMINDER_HEAD =
  "A reminder: this request is still waiting. Please press That's everything, start to go ahead, Add something, or Cancel request. If it stays unanswered, anyone who has posted in this thread, or the Project Manager, can answer instead, and it closes 5 days after the summary was posted.";

/** The reminder message: the head, then Request Summary `n` with That's everything, start, Add something and Cancel request (#961). */
export function reminderMessage(issue: number, n: number, items: SummaryItem[]): { text: string; blocks: unknown[] } {
  const m = summaryMessage(issue, n, items);
  return { text: `${REMINDER_HEAD}\n${m.text}`, blocks: [{ type: 'section', text: { type: 'mrkdwn', text: REMINDER_HEAD } }, ...m.blocks] };
}

/** Decision 22: the close's note in the thread, saying they can post again. */
export const CLOSED_TEXT = "This request had no answer for 5 days, so it's closed and nothing was started. You can post it again as a new message whenever you're ready.";

/** The record's comments (markers let a later run, or a person, find them). */
export const REMINDED_MARK = '<!-- slack: reminded -->';
export const EXPIRED_MARK = '<!-- slack: expired -->';

export function remindedComment(n: number): string {
  return `${REMINDED_MARK}\nRequest Summary ${n} had no answer for 24 hours, so its thread got one reminder with the same three buttons (ADR-0016 decision 22). From now on, anyone in people.json who has posted in the thread, or the Project Manager, may start, add to or cancel it instead (decision 26).`;
}

/** #924: the thread's note when a late change had no answer for 5 days. */
export const DROPPED_TEXT = "This change had no answer for 5 days, so it was dropped. The rest of the request carries on as confirmed before. You can post the change again whenever you're ready.";
export const DROPPED_MARK = '<!-- slack: late-change-dropped -->';

export function droppedComment(n: number, back: number): string {
  return `${DROPPED_MARK}\nRequest Summary ${n}, a late change, had no answer for 5 days, so only the change is dropped: the request keeps Request Summary ${back}, confirmed before it, and its Role tickets carry on (ADR-0016 decisions 22 and 23, #924).`;
}

/**
 * #924: the state once a late change is dropped: confirmed again with the
 * summary confirmed before it. `n` stays the highest posted, so the dropped
 * summary's buttons never match a later one; `confirmedN` names the one kept.
 */
export function dropLate(s: IntakeState): IntakeState {
  const p = s.prior!;
  return {
    stage: 'confirmed',
    n: s.n,
    items: p.items,
    confirmedN: p.n,
    ...(p.by ? { by: p.by } : {}),
    ...(s.posted?.length ? { posted: [...s.posted] } : {}),
    ...(s.strict?.length ? { strict: [...s.strict] } : {}),
  };
}

export function expiredComment(n: number): string {
  return `${EXPIRED_MARK}\nRequest Summary ${n} had no answer for 5 days, so this request closes as not planned with no Role tickets, and its thread was told they can post again (ADR-0016 decision 22).`;
}
