// #286: `needs-human` on an `agent-pr` pull request turns its auto-merge off
// again, whoever adds the label: a Reviewer escalation (verdict.ts), a Role's
// Report job (report.ts, with #171's backstop), or the Project Manager by hand.
// #247 already keeps auto-merge off for a run that is blocked when it ends;
// this covers a label added after auto-merge was turned on.
//
// #308: `needs-human` added to a **ticket** does the same for that ticket's
// open `agent-pr` pull requests (head branch `<n>-…`), whoever adds it: a
// fix-round stop labels the ticket only, so the pull request's own labeled
// event never fires.
//
// Pure rules, no GitHub calls, so tests/site-agents-auto-merge-off.spec.ts
// and tests/site-agents-auto-merge-off-ticket.spec.ts run them directly. The
// runner is auto-merge-off.ts, started by status.yml's `auto-merge-off` job on
// `pull_request_target` labeled or `issues` labeled (events status.yml already
// runs on, so no new Actions policy, #264). It runs with chesamel-bot's App
// token (#321): the job's github.token was refused by
// disablePullRequestAutoMerge ("Resource not accessible by integration").
//
// Every site that adds `needs-human` to a pull request does it with
// chesamel-bot's App token or by hand, so the label fires that event. A label
// added with a workflow's github.token fires no event: a new site doing that
// must start auto-merge-off.ts itself.

import { AGENT_PR, NEEDS_HUMAN } from './engine.ts';

export interface LabelEvent {
  action?: string;
  label?: { name?: string } | null;
  pull_request?: { number: number; labels?: { name: string }[] } | null;
}

export interface IssueLabelEvent {
  action?: string;
  label?: { name?: string } | null;
  issue?: { number: number; pull_request?: unknown } | null;
}

export interface OpenPull {
  number: number;
  state?: string;
  head: { ref: string };
  labels?: { name: string }[];
}

/** The pull request whose auto-merge to turn off, or null when this event isn't one. */
export function autoMergeOffTarget(eventName: string, event: LabelEvent): number | null {
  if (eventName !== 'pull_request_target' || event.action !== 'labeled') return null;
  if (event.label?.name !== NEEDS_HUMAN) return null;
  const pr = event.pull_request;
  if (!pr?.number || !(pr.labels ?? []).some((l) => l.name === AGENT_PR)) return null;
  return pr.number;
}

export type AutoMergeStep = { action: 'disable'; message: string } | { action: 'none'; message: string };

/**
 * What to do, given the pull request's `autoMergeRequest` (GraphQL; null when
 * auto-merge isn't on). Off already is harmless: a notice, never a failure.
 */
export function autoMergeOffStep(pr: number, autoMergeRequest: { enabledAt?: string | null } | null, state = 'OPEN'): AutoMergeStep {
  if (state !== 'OPEN') return { action: 'none', message: `::notice::#${pr} isn't open (${state.toLowerCase()}): nothing to turn off` };
  if (!autoMergeRequest) return { action: 'none', message: `::notice::Auto-merge isn't on for #${pr}: nothing to turn off (${NEEDS_HUMAN} added)` };
  return { action: 'disable', message: `Auto-merge off for #${pr}: ${NEEDS_HUMAN} was added` };
}

/** #308: the ticket whose pull requests to check, or null when this event isn't `needs-human` added to an issue. */
export function ticketAutoMergeOffTarget(eventName: string, event: IssueLabelEvent): number | null {
  if (eventName !== 'issues' || event.action !== 'labeled') return null;
  if (event.label?.name !== NEEDS_HUMAN) return null;
  const issue = event.issue;
  if (!issue?.number || issue.pull_request) return null;
  return issue.number;
}

/** True when `branch` is ticket `n`'s branch (`<n>-slug`): `308-x`, never `3080-x` or `30-x`. */
export function isTicketBranch(n: number, branch: string): boolean {
  return branch.startsWith(`${n}-`);
}

/** #308: ticket `n`'s open `agent-pr` pull requests, by number, from a list of pull requests. */
export function ticketPullRequests(n: number, pulls: OpenPull[]): number[] {
  return pulls
    .filter((p) => (p.state ?? 'open').toLowerCase() === 'open')
    .filter((p) => isTicketBranch(n, p.head.ref))
    .filter((p) => (p.labels ?? []).some((l) => l.name === AGENT_PR))
    .map((p) => p.number)
    .sort((a, b) => a - b);
}

/** The notice for a ticket with no open `agent-pr` pull request: nothing to do, never a failure. */
export function noTicketPullRequestsMessage(n: number): string {
  return `::notice::#${n} has no open ${AGENT_PR} pull request: nothing to turn off (${NEEDS_HUMAN} added)`;
}
