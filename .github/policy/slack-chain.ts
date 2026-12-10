// Nothing outside the chain (#962, ADR-0016 decision 30, Q21): a Slack
// request's ticket starts (the dispatcher) and its pull request merges (the
// `Policy check`) only once the request was grilled and confirmed with
// That's everything, start; anything else goes to the Project Manager with
// `needs-human`. Plain logic, no network. Kept in this folder, which
// policy.yml checks out alone, so run.ts can read it; the dispatcher's jobs
// check out .github/policy too.
//
// The record is the state section chesamel-bot keeps at the end of the
// request's body (.github/agents/slack-summary.ts stateSection, which this
// folder can't import; tests/site-agents-slack-chain.spec.ts keeps the two in
// step):
//
//   <!-- slack-intake-state: {"stage":"confirmed","n":2,...} -->

/** The label on a Slack request's issue (engine.ts SLACK_REQUEST; this folder can't import it). */
const SLACK_REQUEST = 'slack-request';
import { RECORDS_LOGIN } from './slack-approved.ts';

/** Who opens a Slack request's issue (#1247, engine.ts SLACK_REQUEST_AUTHOR): chesamel-records only. */
const REQUEST_AUTHOR = RECORDS_LOGIN;
const STATE_MARKER = /^<!-- slack-intake-state: (\{.*\}) -->$/m;

/** The marker on the one comment that sends a ticket outside the chain to the Project Manager. */
export const CHAIN_MARK = '<!-- slack-chain: outside -->';

/** A ticket whose parent carries `slack-request` is a Slack request's, whoever wrote the parent: the chain decides. */
export const isSlackParent = (labels: string[]) => labels.includes(SLACK_REQUEST);

const posted = (n: unknown) => Number.isInteger(n) && (n as number) >= 1;

/**
 * Why a Slack request's ticket is outside the chain, or null when its request
 * carries the record of a Request Summary confirmed with That's everything,
 * start: stage `confirmed`, or a late change (#924) still being worked out
 * over a summary confirmed before it (`prior`), whose tickets stand until it
 * is confirmed. A cancelled or expired request is outside it.
 */
export function chainProblem(parent: { labels: string[]; author: string; body: string | null | undefined }): string | null {
  if (parent.author !== REQUEST_AUTHOR) return `it was not opened by chesamel-records (written by ${parent.author || 'nobody'}), so it carries no record of the conversation`;
  const m = (parent.body ?? '').match(STATE_MARKER);
  let s: { stage?: unknown; n?: unknown; prior?: { n?: unknown } } | null = null;
  try {
    s = m ? JSON.parse(m[1]) : null;
  } catch {
    s = null;
  }
  if (!s || typeof s !== 'object') return 'it has no Request Summary record';
  if (s.stage === 'cancelled') return 'it was cancelled';
  if (s.stage === 'expired') return 'it closed after 5 days with no answer';
  if (s.stage === 'confirmed' && posted(s.n)) return null;
  if (s.prior && typeof s.prior === 'object' && posted(s.prior.n)) return null;
  return "its Request Summary was never confirmed with That's everything, start";
}

/** The one comment on a ticket the dispatcher or the `Policy check` sends to the Project Manager. */
export function chainComment(o: { request: number; problem: string; pm: string; where: 'start' | 'merge' }): string {
  const what = o.where === 'start' ? "This ticket didn't start" : "This pull request can't merge";
  return [
    CHAIN_MARK,
    `@${o.pm}, ${what}: it belongs to Slack request #${o.request}, and ${o.problem}. A Slack request's work starts and merges only once the request was grilled in its thread and confirmed with That's everything, start (ADR-0016 decision 30, #962), so it waits for you${o.where === 'start' ? ' with \`needs-human\`' : ''}.`,
    '',
    o.where === 'start'
      ? 'Confirm or cancel the request in its thread for the Requester (decision 32), or close this ticket. Once the request is confirmed, taking `needs-human` off starts it again.'
      : 'Confirm or cancel the request in its thread for the Requester (decision 32), or close this pull request. Once the request is confirmed, the `Policy check` passes on its next run (a push, or your approving review).',
  ].join('\n');
}
