// Flaky tests (#794), as pure functions so tests/site-agents-flaky.spec.ts
// can run them on fixtures. flaky.ts reads GitHub and calls them from
// review.yml's `flaky` job.
//
// A CI run whose attempt failed and whose next attempt passed on the same
// commit (the gate's one re-run, review-gate.ts, Q7) had a flaky test. Each
// test that failed in the failed attempt, read from Playwright's GitHub
// annotations (its `github` reporter, playwright.config.ts), gets one
// `role:developer` ticket, `ready-for-agent` added last, or a comment on the
// open one for the same test, found by its marker. A failed attempt with no
// test annotation (a failed install, say) opens nothing.

import { READY } from './engine.ts';
import { quiet } from './review-rules.ts';

/** Every flaky-test ticket carries it, so one listing finds the open ones. */
export const FLAKY_LABEL = 'flaky-test';
export const ROLE_LABEL = 'role:developer';
/** The error quoted in a ticket is cut to this many characters. */
export const MESSAGE_CHARS = 1500;

export interface Attempt {
  conclusion: string | null;
  attempt: number;
}

/** Whether a finished attempt passed after the attempt before it failed. */
export function flakyRerun(run: Attempt, previous: { conclusion: string | null } | null): boolean {
  return run.attempt > 1 && run.conclusion === 'success' && previous?.conclusion === 'failure';
}

/** A check run annotation, as GitHub's annotations API gives it (only the fields read here). */
export interface Annotation {
  annotation_level: string;
  title: string | null;
  path: string;
  message: string;
}

export interface FlakyTest {
  /** The test's file (relative to tests/) and titles, without project or line: the same test keeps its key as lines move. */
  key: string;
  /** The first error Playwright reported for it. */
  message: string;
}

/**
 * The tests that failed, from Playwright's failure annotations: titled
 * `[project] › file:line:col › describe › test`. Anything else (the runner's
 * "Process completed", a job's own `::error::`, warnings and notices) is no test.
 */
export function flakyTests(annotations: Annotation[]): FlakyTest[] {
  const out = new Map<string, FlakyTest>();
  for (const a of annotations) {
    if (a.annotation_level !== 'failure' || !a.title) continue;
    const m = a.title.match(/^(?:\[[^\]]*\] › )?(.+?):\d+:\d+ › (.+)$/);
    if (!m) continue;
    const key = `${m[1]} › ${m[2]}`.replace(/\s+/g, ' ').trim();
    if (!out.has(key)) out.set(key, { key, message: a.message ?? '' });
  }
  return [...out.values()];
}

/** The hidden marker a ticket for this test carries: quiet, and no `--` to end the comment early. */
export const flakyMark = (key: string) => `<!-- flaky-test: ${quiet(key).replace(/--/g, '- -')} -->`;

export interface FlakyContext {
  repo: string;
  runId: number;
  failedAttempt: number;
  passedAttempt: number;
  sha: string;
  /** The pull request CI ran for, if any. */
  pr: number | null;
  /** The jobs that failed in the failed attempt. */
  failedJobs: string[];
}

export type FlakyAction =
  | { do: 'open'; key: string; title: string; body: string; labels: string[]; last: string }
  | { do: 'comment'; issue: number; key: string; body: string };

const attemptUrl = (c: FlakyContext, n: number) => `https://github.com/${c.repo}/actions/runs/${c.runId}/attempts/${n}`;

function where(c: FlakyContext): string[] {
  return [
    `- Failed: attempt ${c.failedAttempt}, ${attemptUrl(c, c.failedAttempt)}${c.failedJobs.length ? ` (${c.failedJobs.map((j) => quiet(j)).join(', ')})` : ''}`,
    `- Passed: attempt ${c.passedAttempt}, ${attemptUrl(c, c.passedAttempt)}`,
    `- Commit \`${c.sha.slice(0, 7)}\`${c.pr ? `, pull request #${c.pr}` : ''}`,
  ];
}

/** The error, quiet and cut, in a fence no backtick in it can close. */
function errorBlock(message: string): string[] {
  const text = quiet(message.length > MESSAGE_CHARS ? `${message.slice(0, MESSAGE_CHARS)}…` : message).replace(/`/g, 'ˋ');
  return text.trim() ? ['```', text, '```'] : ['_No error text._'];
}

function ticketBody(t: FlakyTest, c: FlakyContext): string {
  return [
    flakyMark(t.key),
    '## What to build',
    '',
    `The test \`${quiet(t.key)}\` failed on CI and passed when the failed jobs were re-run on the same commit, so it is flaky (#794). Find why it fails sometimes and make it pass every time.`,
    '',
    ...where(c),
    '',
    'The first error it reported:',
    '',
    ...errorBlock(t.message),
    '',
    '## Settled decisions',
    '',
    "- Opened automatically by review.yml's `Flaky tests` job (#794): a failed attempt, then a passed re-run, on one commit.",
    '- Fix the cause and keep what the test checks: no skipping it, no loosening its checks, no retries.',
    "- This ticket asks for changes to the test's own file when the cause is there (ADR-0011): that pull request waits for a green `Agent review`.",
    "- A choice this ticket doesn't settle: stop with `needs-info` and ask.",
    '',
    '## Acceptance criteria',
    '',
    '- [ ] The pull request names why the test failed sometimes.',
    '- [ ] The test still checks what it checked, and passes on CI.',
    '',
    '## Out of scope',
    '',
    '- Any other test, even one that flaked in the same run: it gets its own ticket. Anything else: `## Follow-ups`.',
  ].join('\n');
}

/** What to do for each flaky test, given the open `flaky-test` issues: one ticket per test, never two. */
export function flakyPlan(tests: FlakyTest[], open: { number: number; body: string | null }[], c: FlakyContext): FlakyAction[] {
  return tests.map((t) => {
    const mark = flakyMark(t.key);
    const existing = open.find((i) => (i.body ?? '').includes(mark));
    if (existing) {
      return { do: 'comment', issue: existing.number, key: t.key, body: ['This test flaked again (#794):', '', ...where(c)].join('\n') };
    }
    const title = `Flaky test: ${quiet(t.key)}`;
    return { do: 'open', key: t.key, title: title.length > 200 ? `${title.slice(0, 199)}…` : title, body: ticketBody(t, c), labels: [ROLE_LABEL, FLAKY_LABEL], last: READY };
  });
}
