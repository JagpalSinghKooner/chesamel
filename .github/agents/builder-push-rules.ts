// What a builder Role's push job may do with the files its model left
// (#1161, ADR-0019 decision 4), as pure rules. builder-push.ts runs them.
//
// Every builder Role (the Developer, Content Writer, SEO Specialist and
// Harness Developer) runs its model with a read-only token. The model never
// pushes, never opens or edits a pull request and never labels or comments:
// it commits on its `<n>-<slug>` branch and leaves its writes as files in
// `.site-agent/` (OUTBOX below), which git ignores. The work job bundles the
// commits and uploads the files; the push job, with no model in it, pushes
// the branch as a fast-forward and then does only this:
//
// - build: opens the run's pull request from the title and body, labelled
//   agent-pr, once the branch is pushed;
// - fix or rebase: replaces the body of the run's own pull request;
// - screenshots: pushes them to the never-merged `screenshots` branch under
//   `pr-<n>/` and points the body's `screenshots/<file>.png` links there;
// - a stop: `needs-info` or `needs-human` on the run's own ticket, then the
//   comment on that ticket.
//
// Anything else in the files is refused, and the push job then stops the
// ticket with `needs-human` before writing anything.
//
// Pure, no network: tests/site-agents-builder-push.spec.ts runs it on fixtures.

import { NEEDS_HUMAN, NEEDS_INFO } from './engine.ts';
import { prProblem } from './harness-push-rules.ts';

/** The files the model writes in `.site-agent/` for the push job. */
export const OUTBOX = {
  bundle: 'push.bundle',
  title: 'pr-title.txt',
  body: 'pr.md',
  stop: 'stop.txt',
  comment: 'comment.md',
  screenshots: 'screenshots',
} as const;

/** GitHub refuses a body or comment over 65,536 characters. */
export const MAX_TEXT = 65_536;
/** At most this many screenshots a run. */
export const MAX_SHOTS = 40;
/** At most this many bytes a screenshot. */
export const MAX_SHOT_BYTES = 8 * 1024 * 1024;

/** The branch the screenshots go to, never merged (as the Designer's). */
export const SHOTS_BRANCH = 'screenshots';

/** A screenshot's file name: letters, digits, dots, hyphens and underscores, ending `.png`. */
const SHOT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.png$/;

/** Null when `name` may be a screenshot's file name. */
export function shotNameProblem(name: string): string | null {
  if (SHOT_NAME.test(name) && !name.includes('..')) return null;
  return `the screenshot \`${name}\` isn't named with letters, digits, dots, hyphens and underscores, ending \`.png\``;
}

/** Whether the bytes start with PNG's signature. */
export function isPng(bytes: Uint8Array): boolean {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return bytes.length > sig.length && sig.every((b, i) => bytes[i] === b);
}

/** Where a screenshot goes on the `screenshots` branch. */
export function shotPath(pr: number, name: string): string {
  return `pr-${pr}/${name}`;
}

/** Its address in the body. */
export function shotUrl(repo: string, pr: number, name: string): string {
  return `https://raw.githubusercontent.com/${repo}/${SHOTS_BRANCH}/${shotPath(pr, name)}`;
}

/**
 * The body with each Markdown link or image to `screenshots/<file>.png` (or
 * `./screenshots/<file>.png`) of a pushed screenshot pointed at its address on
 * the `screenshots` branch. Any other link is left as it is.
 */
export function linkShots(body: string, repo: string, pr: number, names: string[]): string {
  const known = new Set(names);
  return body.replace(/\]\((?:\.\/)?screenshots\/([^)\s]+)\)/g, (all, name: string) => (known.has(name) ? `](${shotUrl(repo, pr, name)})` : all));
}

/** The stop the model asked for in `stop.txt`: one label, nothing else. */
export function stopLabel(text: string): { label: typeof NEEDS_INFO | typeof NEEDS_HUMAN } | { problem: string } {
  const word = text.trim();
  if (word === NEEDS_INFO || word === NEEDS_HUMAN) return { label: word };
  return { problem: `\`.site-agent/${OUTBOX.stop}\` holds \`${word.slice(0, 40)}\`, not \`${NEEDS_INFO}\` or \`${NEEDS_HUMAN}\`` };
}

export interface Outbox {
  mode: string;
  ticket: number;
  /** The run's pull request: a fix's or rebase's, from the guard; none in a build. */
  pr: number | null;
  /** Whether this job pushed the branch. */
  pushed: boolean;
  /** The files' text, null when the model left none. */
  title: string | null;
  body: string | null;
  stop: string | null;
  comment: string | null;
  /** The screenshots' file names. */
  shots: string[];
}

export interface OutboxPlan {
  problems: string[];
  /** build: open the pull request. */
  open?: { title: string; body: string };
  /** fix or rebase: the run's pull request's new body. */
  body?: string;
  /** Screenshots to push, once the pull request's number is known. */
  shots: string[];
  label?: typeof NEEDS_INFO | typeof NEEDS_HUMAN;
  comment?: string;
}

/**
 * What the push job does with the model's files. Any problem refuses the
 * whole plan: the job then writes nothing and stops the ticket.
 */
export function outboxPlan(o: Outbox): OutboxPlan {
  const problems: string[] = [];
  const plan: OutboxPlan = { problems, shots: [] };
  const long = (what: string, text: string) => text.length > MAX_TEXT && problems.push(`${what} is ${text.length} characters, over GitHub's ${MAX_TEXT}`);

  if (o.mode === 'build') {
    // A build that stopped before committing leaves no branch: its title and body open nothing.
    // One that stopped after committing, with no pull request files, opens none either.
    const stoppedWithoutPr = o.stop !== null && o.title === null && o.body === null;
    if (o.pushed && !stoppedWithoutPr) {
      const problem = prProblem(o.title ?? '', o.body ?? '', o.ticket);
      if (problem) problems.push(problem);
      else plan.open = { title: (o.title ?? '').trim().split('\n')[0], body: o.body ?? '' };
    }
  } else if (o.body !== null) {
    if (!o.pr) problems.push(`a ${o.mode} run has no pull request whose body \`.site-agent/${OUTBOX.body}\` could replace`);
    else if (!o.body.trim()) problems.push(`\`.site-agent/${OUTBOX.body}\` is empty, and a pull request's body is never emptied`);
    else plan.body = o.body;
  }
  if (plan.open) long('the pull request body', plan.open.body);
  if (plan.body) long('the pull request body', plan.body);

  if (o.shots.length) {
    if (!plan.open && !o.pr) problems.push('screenshots were left with no pull request to show them in');
    if (o.shots.length > MAX_SHOTS) problems.push(`${o.shots.length} screenshots, over ${MAX_SHOTS}`);
    for (const name of o.shots) {
      const bad = shotNameProblem(name);
      if (bad) problems.push(bad);
    }
    plan.shots = [...o.shots];
  }

  if (o.stop !== null) {
    const stop = stopLabel(o.stop);
    if ('problem' in stop) problems.push(stop.problem);
    else plan.label = stop.label;
  }
  if (o.comment !== null && o.comment.trim()) {
    long('the comment', o.comment);
    plan.comment = o.comment;
  }
  return plan;
}
