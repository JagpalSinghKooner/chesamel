// The Coordinator's rules (#79, ADR-0009 decisions 23, 27, 35, 40 and 41), as
// pure functions with no network, so tests/site-agents-coordinator.spec.ts can
// run them on fixtures. The scripts that use them:
//
//   coordinator-context.ts  role-coordinator.yml  the pre-filtered context file
//   coordinator-tools.ts    role-coordinator.yml  allowed commands and --json-schema
//   coordinator-apply.ts    role-coordinator.yml  validates the answer and applies it
//
// Q60: the model never writes to GitHub. It answers with JSON matching
// coordinator-output.schema.json, and the apply job, the only one holding
// Issues write, makes the issues, sub-issues, blockers, labels and comments.
// So a fooled model can only act inside its own request's sub-issues, and
// Slack (#18, #19) later changes only the apply step.

import { BOT, CHANGE_REQUEST, NEEDS_HUMAN, PROJECT_MANAGER, SLACK_REQUEST, SLACK_REQUEST_AUTHOR, parentDone } from './engine.ts';
import { GREP_RULE } from './grep-rule.ts';
import { blockedAnswerProblems } from './required-steps.ts';
import { isAudience, type Audience } from './audience.ts';
import { intakeProblems, type IntakeAnswer } from './slack-intake.ts';
import { changeFor, changeProblems, type ChangeKind } from './slack-split.ts';
import { skillRules } from './skills.ts';
import { parseState } from './slack-summary.ts';
import { WAIT_MARK } from './usage-limit.ts';
import { overlapProblems, type Overlap } from './slack-overlap.ts';
import { urgentProblems, type Urgent } from './slack-urgent.ts';

export { CHANGE_REQUEST, SLACK_REQUEST };
export const COORDINATOR_MAX_TURNS = 80; // Q62
export const COORDINATOR_TIMEOUT_MINUTES = 30; // Q62
/** Send-backs before the next mismatch adds needs-human (Q63, decision 8). */
export const MAX_SEND_BACKS = 2;
/** main's deployment, which is the Preview until the DNS switch (#21). */
export const PREVIEW = 'https://chesamel.pages.dev';
/** The Roles a Coordinator may open tickets for. Never itself or the Reviewer. */
export const TICKET_ROLES = ['content-writer', 'designer', 'developer', 'seo-specialist'] as const;
/** Headings every child body must carry (.github/ISSUE_TEMPLATE/ticket.md). */
export const REQUIRED_HEADINGS = ['## What to build', '## Settled decisions', '## Acceptance criteria'];

/**
 * `split` a request (from `request` or a restart), `check` a closed split
 * parent (`request-done`), or (#920) take in a Slack request: `intake`.
 * #950: `pr-check` one Slack request's pull request on its own Preview
 * (kind `slack-check`); its ticket input is the pull request's number.
 */
export type Mode = 'split' | 'check' | 'intake' | 'pr-check';
/** The modes coordinator-apply.ts or pr-check-apply.ts close out (watch and refresh have their own). */
export const MODES: readonly Mode[] = ['split', 'check', 'intake', 'pr-check'];
/** #950: the modes that look at a Preview, with the measuring scripts and the Required step. */
export const measures = (mode: string) => mode === 'check' || mode === 'pr-check';
/**
 * `blocked` (#171 Q3): a Required step of mode `check` couldn't run, so the
 * check never passes. `intake` (#920): a Slack request judged (not a request,
 * or the Request Channels its parts belong to).
 */
export type Action = 'ask' | 'split' | 'match' | 'mismatch' | 'blocked' | 'intake';

export interface NewTicket {
  key: string;
  role: (typeof TICKET_ROLES)[number];
  title: string;
  body: string;
  blockedBy: string[];
  /** Q63 and #25 Q2: the child whose work didn't match; 0 on a split. */
  sentBack: number;
  /** #922: on a Slack request's split only, what the ticket changes, which sets its gate (slack-split.ts). */
  change?: ChangeKind;
}

/**
 * #158: an open ticket outside the request that the request overlaps. The
 * apply step tells it with one comment and nothing else (no label, edit or
 * blocker change).
 */
export interface Related {
  ticket: number;
  /** What overlaps, and what the other ticket should drop or check. */
  note: string;
}

export interface Output {
  action: Action;
  summary: string;
  tickets: NewTicket[];
  /** #158: optional, only on `split` or `mismatch`. */
  related?: Related[];
  /** #171 Q3: only with action `blocked`: the Required step and its error. */
  blocked?: { step: string; error: string };
  /** #176: only on `ask`, who the question is for. Left out, it is the Project Manager. */
  audience?: Audience;
  /** #920: only with action `intake`, in mode `intake`. */
  intake?: IntakeAnswer;
  /** #964: only on a Slack request's split (combine, order) or ask (contradiction), slack-overlap.ts. */
  overlaps?: Overlap[];
  /** #965: only on a Slack request's split, slack-urgent.ts. */
  urgent?: Urgent;
}

/** #158: at most this many related tickets, each note at most this long. */
export const MAX_RELATED = 10;
export const MAX_RELATED_NOTE = 1000;

const ACTIONS: Record<Mode, Action[]> = { split: ['ask', 'split'], check: ['match', 'mismatch', 'blocked'], intake: ['intake'], 'pr-check': ['match', 'mismatch', 'blocked'] };
const KEY = /^[a-z0-9-]{1,20}$/;

/** Under an open `parked` sub-issue in mode `check`'s context (#948), so an open child there isn't read as unfinished work of the split. */
export const PARKED_CHILD_NOTE = 'Parked (#634): a follow-up found while building and left for later. Under ADR-0016 decision 41 it never holds this request open (#948).';

/**
 * What a Coordinator run on this issue should do, or null for nothing:
 * - no sub-issues yet: `split`, but only an open `change-request` the Project
 *   Manager wrote (a request by anyone else, or by chesamel-bot, starts nothing);
 *   or (#920, Q1 on #18, the one exception) `intake`, on an open
 *   `slack-request` chesamel-records opened (#1247: never chesamel-bot's)
 *   whose marker's Slack user is in people.json (`slackRequester`, from slack-intake.ts listedRequester);
 *   once its Request Summary is confirmed (`slackStage`, #922), `split`;
 * - every sub-issue closed: `check` (decision 35), an open `parked` one aside
 *   (#948, ADR-0016 decision 41: a parked follow-up never holds its parent);
 * - some still open: nothing, the children are still running.
 * #924 (decision 23): a Slack request with Role tickets runs again too: its
 * `intake` judges a later reply (`slackJudge`) or takes a late change on
 * (`slackLate`: its question, Change something or revised summary), and once
 * the late change is confirmed it is `split` again (rewriting the tickets or
 * adding to them, slack-split.ts latePlan).
 * #945: one closed with its last Role ticket while that late change still
 * waits gets no `check` until the change is confirmed and built, or dropped.
 */
export function coordinatorMode(
  issue: { author: string; labels: string[]; open: boolean; slackRequester?: boolean; slackStage?: string | null; slackJudge?: boolean; slackLate?: boolean; slackLateWaiting?: boolean },
  children: { open: boolean; parked?: boolean }[],
): Mode | null {
  if (issue.open && issue.author === SLACK_REQUEST_AUTHOR && issue.labels.includes(SLACK_REQUEST) && issue.slackRequester === true) {
    if (issue.slackJudge && issue.slackStage !== 'cancelled' && issue.slackStage !== 'expired') return 'intake';
    if (issue.slackLate && issue.slackStage === 'confirmed') return 'split';
    if (issue.slackLate && ['question', 'pm-question', 'change', 'summary'].includes(issue.slackStage ?? '')) return 'intake';
  }
  // #945 (Q9 on #18): closed with its last Role ticket while a late change waits in Slack, the whole-request check waits for it (slack-due.ts starts it once the change is dropped).
  if (!issue.open && issue.author === SLACK_REQUEST_AUTHOR && issue.labels.includes(SLACK_REQUEST) && issue.slackRequester === true && issue.slackLateWaiting) return null;
  if (!children.length) {
    if (!issue.open) return null;
    if (issue.author === PROJECT_MANAGER && issue.labels.includes(CHANGE_REQUEST)) return 'split';
    if (issue.author === SLACK_REQUEST_AUTHOR && issue.labels.includes(SLACK_REQUEST) && issue.slackRequester === true) {
      // #922: a confirmed Request Summary is split into Role tickets; a cancelled request starts nothing.
      if (issue.slackStage === 'confirmed') return 'split';
      // #923: neither does one closed after 5 days with no answer (reopened by hand, it stays closed to the Coordinator).
      if (issue.slackStage === 'cancelled' || issue.slackStage === 'expired') return null;
      // #921: the same mode again after the Requester answers (kind `slack-restart`) or the Project Manager does.
      return 'intake';
    }
    return null;
  }
  return parentDone(children) ? 'check' : null;
}

/**
 * Validates the model's answer for this mode. Returns the output, or the
 * reasons it was refused. `slack` (#922): the request is a confirmed Slack
 * request, so each split ticket names its `change` kind; no other ticket does.
 * `judging` (#924): the intake judges a later thread reply, so its answer says
 * whether it is an addition (slack-intake.ts intakeProblems).
 */
export function parseOutput(raw: string, mode: Mode, children: number[], opts: { slack?: boolean; judging?: boolean } = {}): { ok: true; output: Output } | { ok: false; problems: string[] } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, problems: ['not JSON'] };
  }
  const problems: string[] = [];
  const o = data as Partial<Output> | null;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, problems: ['not an object'] };
  const extra = Object.keys(o).filter((k) => !['action', 'summary', 'tickets', 'related', 'blocked', 'audience', 'intake', 'overlaps', 'urgent'].includes(k));
  if (extra.length) problems.push(`unknown fields: ${extra.join(', ')}`);
  if (!ACTIONS[mode].includes(o.action as Action)) problems.push(`action ${JSON.stringify(o.action)} isn't one of ${ACTIONS[mode].join(', ')} in mode ${mode}`);
  if (typeof o.summary !== 'string' || !o.summary.trim() || o.summary.length > 4000) problems.push('summary must be 1 to 4000 characters');
  if (o.audience !== undefined && !isAudience(o.audience)) problems.push(`audience ${JSON.stringify(o.audience)} isn't requester or project-manager`);
  else if (o.audience !== undefined && o.action !== 'ask') problems.push('only ask takes an audience');
  if (!Array.isArray(o.tickets)) return { ok: false, problems: [...problems, 'tickets must be a list'] };

  // #950: a pull request's mismatch goes back to its own Role as a fix round, so it opens no ticket.
  const wantsTickets = o.action === 'split' || (o.action === 'mismatch' && mode !== 'pr-check');
  if (wantsTickets && !o.tickets.length) problems.push(`${o.action} needs at least one ticket`);
  if (!wantsTickets && o.tickets.length) problems.push(`${o.action} takes no tickets`);
  if (o.tickets.length > 10) problems.push('at most 10 tickets');

  const keys = new Set<string>();
  for (const [i, t] of o.tickets.entries()) {
    const at = `ticket ${i + 1}`;
    if (!t || typeof t !== 'object') {
      problems.push(`${at} isn't an object`);
      continue;
    }
    const tExtra = Object.keys(t).filter((k) => !['key', 'role', 'title', 'body', 'blockedBy', 'sentBack', 'change'].includes(k));
    if (tExtra.length) problems.push(`${at}: unknown fields ${tExtra.join(', ')}`);
    // #922: a Slack request's split names what each ticket changes, which sets the gate.
    if (opts.slack && o.action === 'split') problems.push(...changeProblems(at, t.role, t.change));
    else if (t.change !== undefined) problems.push(`${at}: only a Slack request's split names a change`);
    if (typeof t.key !== 'string' || !KEY.test(t.key)) problems.push(`${at}: bad key`);
    else if (keys.has(t.key)) problems.push(`${at}: key ${t.key} used twice`);
    else keys.add(t.key);
    if (!(TICKET_ROLES as readonly string[]).includes(t.role)) problems.push(`${at}: role ${JSON.stringify(t.role)} isn't one of ${TICKET_ROLES.join(', ')}`);
    if (typeof t.title !== 'string' || !t.title.trim() || t.title.length > 200) problems.push(`${at}: title must be 1 to 200 characters`);
    if (typeof t.body !== 'string' || !t.body.trim() || t.body.length > 20000) problems.push(`${at}: body must be 1 to 20000 characters`);
    else {
      for (const h of REQUIRED_HEADINGS) if (!new RegExp(`^${h}\\s*$`, 'm').test(t.body)) problems.push(`${at}: body lacks "${h}"`);
      // The apply step writes these lines itself (#25 Q2, the Policy check's Requester rule).
      if (/^(Sent back:|Requester:|## Parent\b)/m.test(t.body)) problems.push(`${at}: body must not write its own "Sent back:", "Requester:" or "## Parent"`);
    }
    if (!Array.isArray(t.blockedBy) || t.blockedBy.some((b) => typeof b !== 'string')) problems.push(`${at}: blockedBy must be a list of keys`);
    if (!Number.isInteger(t.sentBack) || t.sentBack < 0) problems.push(`${at}: sentBack must be a whole number`);
    else if (o.action === 'split' && t.sentBack !== 0) problems.push(`${at}: a split sends nothing back (sentBack 0)`);
    else if (o.action === 'mismatch' && !children.includes(t.sentBack)) problems.push(`${at}: sentBack #${t.sentBack} isn't one of this request's children`);
  }
  problems.push(...relatedProblems(o.related, mode === 'pr-check' ? 'pr-check' : o.action));
  // #171 Q3: a blocked answer names its step and error; no other answer carries one.
  if (o.action === 'blocked') problems.push(...blockedAnswerProblems(o.blocked));
  else if (o.blocked !== undefined) problems.push(`${o.action} takes no blocked`);
  // #920: an intake answer carries its judgement; no other answer does.
  if (o.action === 'intake') problems.push(...intakeProblems(o.intake, { judging: opts.judging }));
  else if (o.intake !== undefined) problems.push(`${o.action} takes no intake`);
  // #964: overlapping Slack requests, only on a Slack request's split or ask.
  problems.push(...overlapProblems(o.overlaps, o.action, !!opts.slack));
  // #965: an urgent breakage, only on a Slack request's split.
  // the Project Manager, 8 Dec 2026 ("ping at once"): an intake that is a request may be urgent too.
  problems.push(...urgentProblems(o.urgent, o.action, !!opts.slack, (o.intake as { request?: unknown } | undefined)?.request === true));
  if (problems.length) return { ok: false, problems };

  for (const t of o.tickets) {
    for (const b of t.blockedBy) {
      if (b === t.key) problems.push(`${t.key} blocks itself`);
      else if (!keys.has(b)) problems.push(`${t.key} is blocked by unknown key ${b}`);
    }
  }
  if (!problems.length && hasCycle(o.tickets)) problems.push('the blockers form a cycle');
  if (problems.length) return { ok: false, problems };
  // #1177: the code, not the model, decides `change` for every Role but the Content Writer's.
  if (opts.slack && o.action === 'split') o.tickets = o.tickets.map((t) => ({ ...t, change: changeFor(t.role, t.change!) }));
  return { ok: true, output: o as Output };
}

/** #158: what is wrong with an answer's `related` list, if anything. Leaving it out is fine. */
function relatedProblems(related: unknown, action: unknown): string[] {
  if (related === undefined) return [];
  if (!Array.isArray(related)) return ['related must be a list'];
  const problems: string[] = [];
  if (related.length && action !== 'split' && action !== 'mismatch') problems.push(`${action} takes no related tickets`);
  if (related.length > MAX_RELATED) problems.push(`at most ${MAX_RELATED} related tickets`);
  const seen = new Set<number>();
  for (const [i, r] of related.entries()) {
    const at = `related ${i + 1}`;
    if (!r || typeof r !== 'object' || Array.isArray(r)) {
      problems.push(`${at} isn't an object`);
      continue;
    }
    const extra = Object.keys(r).filter((k) => !['ticket', 'note'].includes(k));
    if (extra.length) problems.push(`${at}: unknown fields ${extra.join(', ')}`);
    const { ticket, note } = r as Partial<Related>;
    if (typeof ticket !== 'number' || !Number.isInteger(ticket) || ticket < 1) problems.push(`${at}: ticket must be a whole number`);
    else if (seen.has(ticket)) problems.push(`${at}: #${ticket} listed twice`);
    else seen.add(ticket);
    if (typeof note !== 'string' || !note.trim() || note.length > MAX_RELATED_NOTE) problems.push(`${at}: note must be 1 to ${MAX_RELATED_NOTE} characters`);
  }
  return problems;
}

function hasCycle(tickets: NewTicket[]): boolean {
  const edges = new Map(tickets.map((t) => [t.key, t.blockedBy]));
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (k: string): boolean => {
    if (state.get(k) === 'done') return false;
    if (state.get(k) === 'visiting') return true;
    state.set(k, 'visiting');
    if ((edges.get(k) ?? []).some(visit)) return true;
    state.set(k, 'done');
    return false;
  };
  return tickets.some((t) => visit(t.key));
}

/** Blockers in an order where each ticket comes after the tickets that block it (not needed by GitHub, but tidy in the comment). */
export function inOrder(tickets: NewTicket[]): NewTicket[] {
  const out: NewTicket[] = [];
  const left = [...tickets];
  while (left.length) {
    const i = left.findIndex((t) => t.blockedBy.every((b) => out.some((o) => o.key === b)));
    out.push(...left.splice(i < 0 ? 0 : i, 1));
  }
  return out;
}

/**
 * An @mention of anyone but the Project Manager is put in backticks, so a
 * model fooled by someone's text can't notify strangers (AGENTS.md).
 */
export const quietMentions = (text: string) =>
  text.replace(/(^|[^\w`])@([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\b/g, (m, pre: string, login: string) => (login === PROJECT_MANAGER ? m : `${pre}\`@${login}\``));

/**
 * #158: every @mention put in backticks, the Project Manager's included, for a
 * note posted on a ticket outside the request, so it pings no one there.
 */
export const quietAllMentions = (text: string) =>
  text.replace(/(^|[^\w`])@([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\b/g, (_m, pre: string, login: string) => `${pre}\`@${login}\``);

const QUOTE_LIMIT = 6000;

/**
 * A child ticket's body: the parent, the Requester and their words quoted
 * (decision 23, ADR-0004, the Policy check's Change Request rule), the
 * `Sent back: #<n>` line #25's Diary writer reads (#25 Q2), then the model's
 * sections.
 */
export function childBody(
  parent: { number: number; author: string; body: string; changeRequest: boolean },
  t: Pick<NewTicket, 'body' | 'sentBack'>,
): string {
  const words = parent.body.trim().replace(/\r\n/g, '\n');
  const cut = words.length > QUOTE_LIMIT ? `${words.slice(0, QUOTE_LIMIT)}\n\n(cut here; the rest is in #${parent.number})` : words;
  const quote = cut
    .split('\n')
    .map((l) => (l ? `> ${l}` : '>'))
    .join('\n');
  const lines = [
    '## Parent',
    '',
    `#${parent.number}, ${parent.changeRequest ? 'a Change Request' : 'a ticket'} the Coordinator split into Role tickets.`,
    '',
    ...(parent.changeRequest ? [`Requester: ${parent.author}`, ''] : []),
    `${parent.changeRequest ? "The Requester's original words" : "The parent's words"}:`,
    '',
    quote,
    '',
    ...(t.sentBack ? [`Sent back: #${t.sentBack}`, ''] : []),
    quietMentions(t.body.trim()),
  ];
  return lines.join('\n') + '\n';
}

/** Markers on the Coordinator's comments, so a later run can count them. */
export const MARK = {
  split: '<!-- coordinator: split -->',
  ask: '<!-- coordinator: ask -->',
  match: '<!-- coordinator: match -->',
  mismatch: '<!-- coordinator: mismatch -->',
  mismatchCap: '<!-- coordinator: mismatch-cap -->',
  stopped: '<!-- coordinator: stopped -->',
  // #920: the intake's three outcomes.
  notRequest: '<!-- coordinator: not-a-request -->',
  taken: '<!-- coordinator: taken-in -->',
  moved: '<!-- coordinator: moved -->',
  // #921: a clarifying question, and a Request Summary posted with its buttons.
  slackQuestion: '<!-- coordinator: slack-question -->',
  summary: '<!-- coordinator: request-summary -->',
  // #924: a later reply judged: no change, or something unrelated; and a late change split.
  noChange: '<!-- coordinator: no-change -->',
  unrelated: '<!-- coordinator: unrelated -->',
  lateSplit: '<!-- coordinator: late-split -->',
} as const;

/** Every Coordinator comment's marker starts this way (MARK above). */
export const COORDINATOR_MARK_PREFIX = '<!-- coordinator: ';

/**
 * #928 (#272, every step safe to re-run): whether the `slack` job sends kind
 * `request` again for a Slack request record it finds already open for the
 * same message. True only when the Coordinator has left no outcome on it yet:
 * the record is open, carries no Request Summary state (slack-summary.ts),
 * no `needs-human` (a stopped run waits for the Project Manager's restart),
 * and chesamel-bot has posted no Coordinator comment (any MARK: taken in,
 * moved, not a request, stopped, a question or a summary) and no usage-limit
 * wait (a run that is waiting will start again by itself). So a dispatch that
 * failed after the issue opened is sent again on the next delivery of the
 * same message, and nothing already under way starts twice.
 */
export function intakeNotStarted(r: { open: boolean; labels: readonly string[]; body: string | null; comments: readonly RecordComment[] }): boolean {
  if (!r.open || r.labels.includes(NEEDS_HUMAN) || parseState(r.body)) return false;
  return !r.comments.some((c) => {
    const text = c.body ?? '';
    return c.author === BOT && (text.includes(COORDINATOR_MARK_PREFIX) || text.includes(WAIT_MARK));
  });
}

/** A comment on a record: who wrote it and what it says. */
export interface RecordComment {
  author: string | null | undefined;
  body: string | null;
}

/**
 * #928: a Coordinator run for ticket `n` not finished yet (queued, waiting
 * for its concurrency group, or running), read from role-coordinator.yml's
 * runs, whose titles name their ticket ("Coordinator: intake #42"). The
 * `slack` job then sends nothing again: that run takes the record in, and a
 * second would post a second reply in its thread.
 */
export function coordinatorRunInFlight(runs: readonly { display_title: string; status: string | null }[], n: number): boolean {
  const title = new RegExp(`^Coordinator: \\S+ #${n}$`);
  return runs.some((r) => r.status !== 'completed' && title.test(r.display_title));
}

/**
 * #158: the marker on an overlap comment, one per request and round (the
 * Role tickets it opened), so a re-run never posts the same one twice while a
 * later send-back round may still tell the ticket about its new tickets.
 */
export const overlapMark = (request: number, opened: number[]) =>
  `<!-- coordinator: overlap #${request} via ${[...opened]
    .sort((a, b) => a - b)
    .map((n) => `#${n}`)
    .join(',')} -->`;

/**
 * #158: why a related ticket gets no overlap comment, or null when it gets
 * one. #1177 (the Project Manager, 10 Dec 2026): the model's output can't
 * steer other tickets, so only an open sub-issue of the same request opened
 * in an earlier round (`earlier`: the request's children read before this
 * run opened any) gets it. The tickets this run opened (`opened`), the
 * request itself, a pull request and anything outside the request are
 * skipped, and named in the request's comment. `issue` is null when GitHub
 * has no such issue.
 */
export function relatedSkip(
  issue: { number: number; state: 'open' | 'closed'; pull_request?: unknown } | null,
  request: number,
  earlier: number[],
  opened: number[],
): string | null {
  if (!issue) return 'missing';
  if (issue.pull_request) return 'a pull request';
  if (issue.number === request) return 'the request itself';
  if (opened.includes(issue.number)) return 'opened by this run';
  if (!earlier.includes(issue.number)) return 'outside this request';
  if (issue.state !== 'open') return 'closed';
  return null;
}

/** #158: the comment on a related ticket, naming the request and the Role tickets it opened. */
export function overlapComment(request: number, opened: number[], note: string): string {
  const list = opened.map((n) => `#${n}`).join(', ');
  return [
    overlapMark(request, opened),
    `## Overlap with #${request}`,
    '',
    `The Coordinator found that request #${request} overlaps this ticket. Its Role ticket${opened.length === 1 ? '' : 's'}: ${list}.`,
    '',
    quietAllMentions(note.trim()),
    '',
  ].join('\n');
}

/** #158: the lines a split or mismatch comment adds about related tickets. */
export function relatedLines(told: number[], skipped: { ticket: number; why: string }[]): string[] {
  if (!told.length && !skipped.length) return [];
  return ['', 'Overlapping tickets:', '', ...told.map((n) => `- #${n}: told in a comment`), ...skipped.map((s) => `- #${s.ticket}: skipped (${s.why})`)];
}

/**
 * Q63: a mismatch sends work back while fewer than MAX_SEND_BACKS have been
 * sent, plus one more for each time the Project Manager restarted it after
 * the cap. Otherwise it adds needs-human. Counted from chesamel-bot's own
 * comments on the parent.
 */
export function sendBackAllowed(botComments: string[]): boolean {
  const sent = botComments.filter((c) => c.includes(MARK.mismatch)).length;
  const capped = botComments.filter((c) => c.includes(MARK.mismatchCap)).length;
  return sent < MAX_SEND_BACKS + capped;
}

/** The Coordinator's allowed and banned tools (Q60). Read only; `check` and (#950) `pr-check` add measuring the Preview. A ban wins over an allow. */
export function coordinatorTools(mode: Mode) {
  const allowed = ['Read', 'Glob', 'Grep', GREP_RULE, 'Bash(git log:*)', 'Bash(git show:*)', 'Bash(git diff:*)'];
  // #960: its own skills from our copy of Matt Pocock's, in every mode.
  allowed.push(...skillRules('coordinator'));
  if (measures(mode)) {
    // #153 Q3: motion.mjs to hover on the Preview, text.mjs to read its wording.
    for (const script of ['measure.mjs', 'shots.mjs', 'motion.mjs', 'text.mjs']) {
      const run = `node scripts/measure-live/${script}`;
      // #153: flags, since an allow rule never matches past BASE=… in front. The
      // first rule already allows any arguments; the second documents the
      // Preview form. scripts/measure-live/args.mjs is what limits the sites.
      allowed.push(`Bash(${run}:*)`, `Bash(${run} --base=${PREVIEW} --tag=preview:*)`);
    }
  }
  const banned = [
    'Edit',
    'MultiEdit',
    'Write',
    'NotebookEdit',
    'WebFetch',
    'WebSearch',
    'Bash(gh:*)',
    'Bash(git push:*)',
    'Bash(git commit:*)',
    'Bash(git log --output:*)',
    'Bash(git show --output:*)',
    'Bash(git diff --output:*)',
    'Bash(npm:*)',
    'Bash(npx:*)',
    'Bash(curl:*)',
    'Bash(wget:*)',
  ];
  return { allowed, banned };
}
