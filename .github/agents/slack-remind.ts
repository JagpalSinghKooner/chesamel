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
//
// #939 (Q6 on #18, "same as summaries"): a round of questions for the
// Requester (stage `question`) and an Add something waiting for its reply
// (stage `change`) are reminded and closed the same way, their clock started
// when they were asked (`waitStarts()`, written by coordinator-apply.ts and
// slack-receive.ts). The Project Manager's questions (`pm-question`) wait on
// GitHub and never are. Their reminder is one plain line, with no buttons and
// no stand-ins: only a summary's reminder lets someone stand in (decision 26).

import { parseState, standInText, summaryMessage, type IntakeState, type Stage, type SummaryItem } from './slack-summary.ts';

/** #939: the stages waiting on someone in Slack, so timed: a summary's buttons, a round of questions, an Add something's reply. */
const TIMED: readonly Stage[] = ['summary', 'question', 'change'];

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
  if (!TIMED.includes(s.stage)) return { do: 'none', why: `stage ${s.stage}, not a Request Summary, question or Add something waiting in Slack` };
  const at = s.at ? Date.parse(s.at) : NaN;
  if (Number.isNaN(at)) return { do: 'none', why: s.stage === 'summary' ? `Request Summary ${s.n} has no posting time (posted before #923)` : `its ${s.stage} has no asking time (asked before #939)` };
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
    // #944: a Preview's Needs changes still waiting for its reply isn't part of the change, so it stays.
    ...(s.changes ? { changes: { ...s.changes } } : {}),
  };
}

/**
 * #944 (the Project Manager's answer, Q8 on ADR-0016 PR #959): Cancel request,
 * or a typed "cancel", while a late change is still being settled (its
 * question, its Add something or its summary waiting for the buttons) drops
 * only that change (`drop-change`, dropLate): the request carries on with the
 * summary confirmed before it. Anything else, including a late change already
 * started with That's everything, start, cancels the request (decision 13).
 * `already-dropped`: the Cancel button (`button`, the summary number it
 * carries) of a summary already dropped, by this or the 5-day drop (the state's
 * `confirmedN` is below it), pressed again: it only gets a reply, so a second
 * click never cancels the request. A typed "cancel" (no `button`) then does.
 */
export function cancelStep(s: IntakeState | null, button: number | null = null): 'drop-change' | 'cancel' | 'already-dropped' {
  const settling = s?.stage === 'summary' || s?.stage === 'question' || s?.stage === 'pm-question' || s?.stage === 'change';
  if (settling && s?.late && s.prior) return 'drop-change';
  if (s?.stage === 'confirmed' && s.confirmedN && button !== null && button > s.confirmedN) return 'already-dropped';
  return 'cancel';
}

/** #944: the thread's reply to the Cancel button of a change already dropped. */
export const ALREADY_DROPPED_TEXT = 'That change was already dropped. The rest of the request carries on as confirmed before.';

export const CANCELLED_CHANGE_MARK = '<!-- slack: late-change-cancelled -->';

/**
 * #944: the record's note when a late change is cancelled; `standInFor` names
 * the Requester a stand-in acted for, and `pm` (the Project Manager's login,
 * when the change's question was waiting for them) tells them it no longer does.
 */
export function cancelledChangeComment(n: number, back: number, by: string, standInFor: string | null, pm: string | null = null, why = 'after the 24-hour reminder went unanswered (decision 26)'): string {
  // #963: `why` names the Project Manager's standing in at any time (slack-handover.ts standInWhy).
  const who = standInFor ? `${by}, standing in for ${standInFor} ${why},` : by;
  const asked = pm ? `\n\n@${pm}, the question this change asked you no longer waits for an answer.` : '';
  return `${CANCELLED_CHANGE_MARK}\n${who} cancelled Request Summary ${n}, a late change, in Slack, so only the change is dropped: the request keeps Request Summary ${back}, confirmed before it, and its Role tickets carry on (ADR-0016 decisions 13 and 23, #944).${asked}`;
}

/** #944: the thread's reply when a late change is cancelled, naming a stand-in. */
export function cancelledChangeReply(standIn: { by: string; for: string } | null): string {
  if (!standIn) return 'Cancelled that change. The rest of the request carries on as confirmed before.';
  return `${standInText('cancel', standIn.by, standIn.for)} That change is dropped; the rest of the request carries on as confirmed before.`;
}

export function expiredComment(n: number): string {
  return `${EXPIRED_MARK}\nRequest Summary ${n} had no answer for 5 days, so this request closes as not planned with no Role tickets, and its thread was told they can post again (ADR-0016 decision 22).`;
}

// ---------------------------------------------------------------- #939: a question or an Add something

/**
 * #939: the state fields that start a question's or an Add something's clock
 * when it is asked: its time, and no reminder carried over from the summary
 * before it (one carried over would close it with no reminder of its own).
 */
export const waitStarts = (now: Date = new Date()): Pick<IntakeState, 'at' | 'reminded'> => ({ at: now.toISOString(), reminded: undefined });

/**
 * #939: the state once a question or an Add something is answered (the reply
 * copied, the intake restarted): its clock stops, so a slow or stopped intake
 * never reminds or closes someone who did answer. Null for any other stage.
 */
export function waitAnswered(s: IntakeState | null): IntakeState | null {
  if (!s || (s.stage !== 'question' && s.stage !== 'change') || !s.at) return null;
  return { ...s, at: undefined, reminded: undefined };
}

/** #939: the thread's reminder on a round of questions or an Add something waiting for its reply (no buttons: they are above). */
export function waitReminder(stage: 'question' | 'change', late: boolean): string {
  const since = stage === 'question' ? 'the questions were asked' : 'Add something was pressed';
  const end = late ? `the change is dropped 5 days after ${since}, and the rest of the request carries on as confirmed before` : `it closes 5 days after ${since}`;
  return stage === 'question'
    ? `A reminder: this request is still waiting for your answers to the questions above. Please reply in this thread. If it stays unanswered, ${end}.`
    : `A reminder: this request is still waiting for what you'd like to add or change. Please reply in this thread, or press That's everything, start on the summary above. If it stays unanswered, ${end}.`;
}

/** What waited, in the record's words. */
function waited(s: IntakeState): string {
  if (s.stage === 'question') return `The questions asked in its thread${s.rounds ? ` (round ${s.rounds})` : ''}`;
  if (s.stage === 'change') return `Add something, pressed on Request Summary ${s.n},`;
  return `Request Summary ${s.n}`;
}

/** #939: the record's comment when a question's or an Add something's reminder went out. */
export function waitRemindedComment(s: IntakeState): string {
  return `${REMINDED_MARK}\n${waited(s)} had no answer for 24 hours, so its thread got one reminder (ADR-0016 decision 22, #939).`;
}

/** #939: the record's comment when a question or an Add something had no answer for 5 days. */
export function waitExpiredComment(s: IntakeState): string {
  return `${EXPIRED_MARK}\n${waited(s)} had no answer for 5 days, so this request closes as not planned with no Role tickets, and its thread was told they can post again (ADR-0016 decision 22, #939).`;
}

/** #939: the record's comment when a late change's question or Add something had no answer for 5 days. */
export function waitDroppedComment(s: IntakeState): string {
  return `${DROPPED_MARK}\n${waited(s)} on a late change, had no answer for 5 days, so only the change is dropped: the request keeps Request Summary ${s.prior!.n}, confirmed before it, and its Role tickets carry on (ADR-0016 decisions 22 and 23, #939).`;
}

// ---------------------------------------------------------------- #945: a late change waiting when the last ticket closes

/**
 * #945 (Q9 on #18): a late change still waiting in Slack, for its buttons, an
 * answer in the thread or an Add something's reply (the timed stages). When
 * the request's last Role ticket closes meanwhile (the record closes with it,
 * parent-close.ts), the whole-request check waits for it (coordinatorMode,
 * and lateHoldsCheck for the watch and a refresh), and slack-due.ts still
 * reminds and drops it. A Project Manager's round on GitHub is never timed,
 * so it never holds the check (nothing would ever drop it).
 */
export const lateWaiting = (s: IntakeState | null | undefined): boolean => !!s && !!s.late && !!s.prior && TIMED.includes(s.stage);
/** #945: a request's body says its whole-request check waits for a late change. */
export const lateHoldsCheck = (body: string | null | undefined): boolean => lateWaiting(parseState(body));

/**
 * #945: how far back slack-due.ts reads closed records (GitHub's `since`, by
 * `updated_at`). The clock's start and its reminder each update the record,
 * so one due a reminder or a drop was updated well inside this window.
 */
export const LATE_CLOSED_WINDOW_MS = CLOSE_AFTER_MS + 2 * 24 * HOUR_MS;
