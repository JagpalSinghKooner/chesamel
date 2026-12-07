// A red full suite on main (#792). Pull requests run only the tests they
// touch (test-selection.ts), so the full suite runs on every push to main,
// after each merge (ci.yml). When it fails, main-red.yml's job opens one
// `role:developer` `priority:high` ticket naming the failing tests and the
// merge, with `ready-for-agent` added last so the dispatcher starts it; with
// one already open it comments there instead, once per commit. No rollback:
// the production check covers a broken site (#175).
//
// Pure rules, no GitHub client, so the tests import this file directly.
// main-red.ts runs them.

export const MAIN_RED_MARKER = '<!-- main-red -->';
export const MAIN_RED_COMMIT = (sha: string) => `<!-- main-red: ${sha} -->`;
/** Opened with these; `ready-for-agent` goes on last, on its own. */
export const MAIN_RED_LABELS = ['role:developer', 'priority:high'] as const;
/** At most this many tests are named; the rest are counted. */
export const MAX_NAMED = 30;

/** A check-run annotation, as GET /check-runs/{id}/annotations gives it. */
export interface Annotation {
  path?: string | null;
  title?: string | null;
  message?: string | null;
  annotation_level?: string | null;
}

/** A failed shard job and the annotations Playwright's github reporter left on it. */
export interface FailedJob {
  name: string;
  url: string;
  annotations: Annotation[];
}

export interface Pull {
  number: number;
  title: string;
}

/**
 * The failing tests, one per line as Playwright names them
 * ("[chromium] › smoke.spec.ts:5:3 › / loads without errors"), from the
 * shards' failure annotations. GitHub's own "Process completed with exit
 * code 1" lines and notices are left out.
 */
export function failingTests(jobs: readonly FailedJob[]): string[] {
  const out = new Set<string>();
  for (const job of jobs) {
    for (const a of job.annotations) {
      if (a.annotation_level !== 'failure') continue;
      const title = (a.title ?? '').trim();
      if (title.includes(' › ')) out.add(title);
      else if (a.path && /\.spec\.ts$/.test(a.path)) out.add(title ? `${a.path} › ${title}` : a.path);
    }
  }
  return [...out].sort();
}

/** The merged pull request behind a commit on main, from GET /commits/{sha}/pulls, else from its "(#n)" subject. */
export function mergedPull(pulls: readonly (Pull & { merged_at?: string | null })[], subject: string): Pull | null {
  const merged = pulls.find((p) => p.merged_at);
  if (merged) return { number: merged.number, title: merged.title };
  const n = subject.match(/\(#(\d+)\)\s*$/)?.[1];
  return n ? { number: Number(n), title: subject.replace(/\s*\(#\d+\)\s*$/, '') } : null;
}

interface Report {
  sha: string;
  pull: Pull | null;
  jobs: readonly FailedJob[];
  runUrl: string;
}

function failureLines({ jobs, runUrl }: Report): string[] {
  const tests = failingTests(jobs);
  const named = tests.slice(0, MAX_NAMED).map((t) => `- \`${t.replace(/`/g, "'")}\``);
  if (tests.length > MAX_NAMED) named.push(`- …and ${tests.length - MAX_NAMED} more: see [the run](${runUrl}).`);
  if (tests.length) named.push(`- GitHub keeps at most 10 failure annotations a step, so this list may be short: the run's \`playwright-report-shard-<n>-of-3\` artifacts have every failure.`);
  if (!tests.length) named.push(`- No failing test was named (a shard may have failed before its tests ran). Failed jobs: ${jobs.map((j) => `[${j.name}](${j.url})`).join(', ') || 'none read'}.`);
  return named;
}

const short = (sha: string) => sha.slice(0, 7);
const merge = ({ sha, pull }: Report) => (pull ? `#${pull.number} (${pull.title}), merged as ${short(sha)}` : `commit ${short(sha)}`);

/** The new ticket. */
export function mainRedTicket(r: Report): { title: string; body: string; labels: string[] } {
  const tests = failingTests(r.jobs);
  const count = tests.length ? `${tests.length} failing test${tests.length === 1 ? '' : 's'}` : 'a failed shard';
  return {
    title: `Full suite red on main after ${r.pull ? `#${r.pull.number}` : short(r.sha)}: ${count}`,
    labels: [...MAIN_RED_LABELS],
    body: [
      MAIN_RED_MARKER,
      MAIN_RED_COMMIT(r.sha),
      '## Parent',
      '',
      `Opened automatically by main-red.yml (#792): pull requests run only the tests they touch, and the full suite on main failed after ${merge(r)}. [The run](${r.runUrl}).`,
      '',
      '## What to build',
      '',
      'Make the full suite pass on main again. The failing tests:',
      '',
      ...failureLines(r),
      '',
      '## Settled decisions',
      '',
      `- Fix the site or the code ${r.pull ? `#${r.pull.number}` : 'the commit'} changed so these tests pass again, without changing what the tests check.`,
      "- If a test itself is wrong (it checks behaviour the merged pull request deliberately changed, as its ticket settles), stop with `needs-info` and ask; don't change the test on your own.",
      '- Nothing is rolled back: the production check (#175) covers a broken site.',
      '',
      '## Acceptance criteria',
      '',
      '- [ ] Every test named above passes on main, and the full suite on main is green.',
      '',
      '## Out of scope',
      '',
      '- Anything else: `## Follow-ups`.',
    ].join('\n'),
  };
}

/** The comment on the ticket already open, for a later red commit. */
export function mainRedComment(r: Report): string {
  return [MAIN_RED_COMMIT(r.sha), `The full suite failed on main again, after ${merge(r)}. [The run](${r.runUrl}). The failing tests:`, '', ...failureLines(r)].join('\n');
}

/** The open ticket this opened earlier, lowest number first, or null. */
export function openMainRed<T extends { number: number; body: string | null; pull_request?: unknown }>(issues: readonly T[]): T | null {
  return [...issues].filter((i) => !i.pull_request && (i.body ?? '').includes(MAIN_RED_MARKER)).sort((a, b) => a.number - b.number)[0] ?? null;
}
