// #286: `needs-human` on an `agent-pr` pull request turns its auto-merge off
// again, whoever adds the label: a Reviewer escalation (verdict.ts), a Role's
// Report job (report.ts, with #171's backstop), or the Project Manager by hand.
// #247 already keeps auto-merge off for a run that is blocked when it ends;
// this covers a label added after auto-merge was turned on.
//
// Pure rules, no GitHub calls, so tests/site-agents-auto-merge-off.spec.ts
// runs them directly. The runner is auto-merge-off.ts, started by
// status.yml's `auto-merge-off` job on `pull_request_target` labeled (an
// event status.yml already runs on, so no new Actions policy, #264).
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
