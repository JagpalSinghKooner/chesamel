import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { plan } from '../.github/agents/engine';
import { ticket } from '../.github/agents/fixtures';
import { CHECK_WORKFLOW as AGENTS_CHECK_WORKFLOW, productionSection } from '../.github/agents/production-rules';
import {
  CHECK_WORKFLOW,
  HOLD_MARKER,
  closedEarlyComment,
  liftedBy,
  productionHold,
  readUncheckedHoldInput,
  type CheckRun,
  type HoldInput,
  type RedIssue,
} from '../.github/policy/hold';
import { evaluate, report, type PolicyInput } from '../.github/policy/policy';

// #218: closing a production-red issue lifts the hold only once a production
// check has passed on main's head (ADR-0010 decision 7). One rule,
// .github/policy/hold.ts, read by the dispatcher, the Policy check, the
// status issue and production-hold.yml.

const yml = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');

const CLOSED_AT = '2026-12-02T20:44:12Z';
const issue = (number: number, over: Partial<RedIssue> = {}): RedIssue => ({ number, state: 'closed', closed_at: CLOSED_AT, ...over });
let ids = 0;
const run = (head_sha: string, created_at: string, conclusion: string | null = 'success', event = 'push'): CheckRun => ({
  id: ++ids,
  head_sha,
  conclusion,
  event,
  created_at,
});

// The four cases in the acceptance criteria

test('no red issue ever: not held, even while the head check runs', () => {
  expect(productionHold({ issues: [], runs: [run('head', '2026-12-02T21:00:00Z', null)], head: 'head' })).toBeNull();
});

test('an open red issue holds, whatever the checks say', () => {
  const input: HoldInput = {
    issues: [issue(214, { state: 'open', closed_at: null }), issue(212, { state: 'open', closed_at: null }), issue(210)],
    runs: [run('head', '2026-12-02T21:00:00Z')],
    head: 'head',
  };
  expect(productionHold(input)).toEqual({ issue: 212, open: true });
});

test("closed with the head's check not yet green: still held, waiting on main's head", () => {
  const runs = [run('broke', '2026-12-02T20:00:00Z', 'failure'), run('head', '2026-12-02T20:50:00Z', null)];
  expect(productionHold({ issues: [issue(210)], runs, head: 'head' })).toEqual({ issue: 210, open: false, sha: 'head' });
  // A failed check on the head holds too.
  const failed = [run('broke', '2026-12-02T20:00:00Z', 'failure')];
  expect(productionHold({ issues: [issue(210)], runs: failed, head: 'broke' })).toEqual({ issue: 210, open: false, sha: 'broke' });
});

test('closed and green on the head: lifted, whether the check passed before or after the close', () => {
  const after = [run('broke', '2026-12-02T20:00:00Z', 'failure'), run('fix', '2026-12-02T20:50:00Z')];
  expect(productionHold({ issues: [issue(210)], runs: after, head: 'fix' })).toBeNull();
  const before = [run('broke', '2026-12-02T20:00:00Z', 'failure'), run('fix', '2026-12-02T20:30:00Z')];
  expect(productionHold({ issues: [issue(210)], runs: before, head: 'fix' })).toBeNull();
});

// Around the edges

test('the newest finished run on a commit decides it: a re-run that passes lifts, a newer failure holds', () => {
  const rerun = [run('head', '2026-12-02T20:00:00Z', 'failure'), run('head', '2026-12-02T20:50:00Z')];
  expect(productionHold({ issues: [issue(210)], runs: rerun, head: 'head' })).toBeNull();
  const worse = [run('head', '2026-12-02T20:00:00Z'), run('head', '2026-12-02T20:50:00Z', 'failure')];
  expect(productionHold({ issues: [issue(210)], runs: worse, head: 'head' })).not.toBeNull();
});

test('a manual run proves nothing: it may have checked another deploy', () => {
  const runs = [run('head', '2026-12-02T20:50:00Z', 'success', 'workflow_dispatch')];
  expect(productionHold({ issues: [issue(210)], runs, head: 'head' })).toEqual({ issue: 210, open: false, sha: 'head' });
});

test('once a check passes after the close, a later merge is not held while its own check runs', () => {
  const runs = [run('broke', '2026-12-02T20:00:00Z', 'failure'), run('fix', '2026-12-02T20:30:00Z'), run('next', '2026-12-02T22:00:00Z', null)];
  expect(productionHold({ issues: [issue(210)], runs, head: 'next' })).toBeNull();
});

test("an older good run, from before main's head at the close, doesn't lift it", () => {
  const runs = [run('old-good', '2026-12-02T19:00:00Z'), run('broke', '2026-12-02T20:00:00Z', 'failure')];
  expect(productionHold({ issues: [issue(210)], runs, head: 'broke' })).not.toBeNull();
});

test('the newest closed red issue is the one that waits', () => {
  const issues = [issue(210, { closed_at: '2026-12-02T20:44:12Z' }), issue(212, { closed_at: '2026-12-02T20:57:42Z' })];
  const runs = [run('fix', '2026-12-02T20:50:00Z'), run('broke-again', '2026-12-02T20:55:00Z', 'failure')];
  expect(productionHold({ issues, runs, head: 'broke-again' })).toEqual({ issue: 212, open: false, sha: 'broke-again' });
});

test('a pull request labelled production-red is not an issue', () => {
  expect(productionHold({ issues: [issue(5, { state: 'open', closed_at: null, pull_request: {} })], runs: [], head: 'h' })).toBeNull();
});

// Reading it from GitHub

test('readUncheckedHoldInput reads only the issues when none closed or one is open, else main and the check runs', async () => {
  const calls: string[] = [];
  const get = (answers: Record<string, unknown>) =>
    (async (path: string) => {
      calls.push(path);
      const key = Object.keys(answers).find((k) => path.startsWith(k))!;
      return answers[key];
    }) as <T>(path: string) => Promise<T>;
  await readUncheckedHoldInput(get({ '/issues': [] }));
  await readUncheckedHoldInput(get({ '/issues': [issue(1, { state: 'open', closed_at: null })] }));
  expect(calls).toEqual(['/issues?state=all&labels=production-red&per_page=100', '/issues?state=all&labels=production-red&per_page=100']);
  calls.length = 0;
  const input = await readUncheckedHoldInput(get({ '/issues': [issue(210)], '/commits/main': { sha: 'head' }, '/actions/': { workflow_runs: [run('head', '2026-12-02T21:00:00Z')] } }));
  expect(calls.slice(1)).toEqual(['/commits/main', '/actions/workflows/production-check.yml/runs?branch=main&event=push&per_page=100']);
  expect(input.head).toBe('head');
  expect(CHECK_WORKFLOW).toBe(AGENTS_CHECK_WORKFLOW);
});

// The three readers

test('dispatcher: a closed issue still waiting holds the frontier, naming the commit', () => {
  const p = plan([ticket(4)], new Set(['role-developer.yml']), null, 210, 'abcdef1234');
  expect(p.start).toEqual([]);
  expect(p.held).toContain('#210 is closed');
  expect(p.held).toContain('abcdef1');
  const src = readFileSync('.github/agents/dispatch.ts', 'utf8');
  expect(src).toContain("import { readHold, type Hold } from '../policy/hold.ts'");
  expect(src).toContain('plan([], workflows, preferred, red.issue, red.open ? null : red.sha)');
});

const pr = (over: Partial<PolicyInput> = {}): PolicyInput => ({
  author: 'chesamel-bot[bot]',
  headSha: 'head1',
  body: 'Ticket: #12',
  commitMessages: ['A change'],
  files: [{ filename: 'src/pages/index.astro', status: 'modified' }],
  reviews: [],
  isChangeRequest: false,
  ...over,
});

test("policy: a closed issue still waiting holds anyone else's pull request, approval only", () => {
  const result = evaluate(pr({ productionRed: 210, productionWaitsFor: 'abcdef1234' }));
  expect(result.failures.map((f) => f.rule)).toEqual(['production-red']);
  expect(result.approvalOnly).toBe(true);
  expect(report(result).summary).toContain("#210 is closed, but no production check has passed on main's head (abcdef1)");
  expect(evaluate(pr({ author: 'JagpalSinghKooner', productionRed: 210, productionWaitsFor: 'abcdef1234' })).conclusion).toBe('success');
});

test('status: a closed issue still waiting shows red, naming the commit', () => {
  const text = productionSection({ redIssue: 210, waitsFor: 'abcdef1234', lastGoodSha: null });
  expect(text).toContain('**Red:** #210 is closed');
  expect(text).toContain('commit abcdef1');
});

// Closing early, and the check lifting it

test('closing early: the comment names the commit it waits on, marked once per commit', () => {
  const body = closedEarlyComment({ issue: 210, open: false, sha: 'abcdef1234567890' });
  expect(body.startsWith(HOLD_MARKER('abcdef1234567890'))).toBe(true);
  expect(body).toContain('it waits for a green production check on `abcdef1234567890`');
  expect(body).not.toContain('@');
});

test('a passing check lifts only when it is what ended a hold', () => {
  const broke = run('broke', '2026-12-02T20:00:00Z', 'failure');
  const fix = run('fix', '2026-12-02T20:50:00Z');
  expect(liftedBy({ issues: [issue(210)], runs: [broke, fix], head: 'fix' }, fix.id)).toBe(true);
  // An ordinary merge's green check, long after the hold lifted.
  const next = run('next', '2026-12-02T22:00:00Z');
  expect(liftedBy({ issues: [issue(210)], runs: [broke, fix, next], head: 'next' }, next.id)).toBe(false);
  // Still open: the issue holds, the check lifts nothing.
  expect(liftedBy({ issues: [issue(210, { state: 'open', closed_at: null })], runs: [broke, fix], head: 'fix' }, fix.id)).toBe(false);
  // No red issue ever.
  expect(liftedBy({ issues: [], runs: [fix], head: 'fix' }, fix.id)).toBe(false);
});

test('production-hold.yml: a successful push check on main wakes it; the comment job alone holds a secret', () => {
  const w = yml('production-hold.yml');
  expect(w).toMatch(/workflow_run:\n\s+workflows: \[Production check\]\n\s+types: \[completed\]/);
  expect(w).toContain("github.event.workflow_run.conclusion == 'success'");
  expect(w).toContain("github.event.workflow_run.event == 'push'");
  expect(w).toContain("github.event.workflow_run.head_branch == 'main'");
  expect(w).toContain("if: needs.decide.outputs.rerun == 'true'");
  expect(w).toContain("needs.decide.outputs.lift == 'true'");
  expect(w).toContain("if: needs.decide.outputs.comment == 'true'");
  const comment = w.slice(w.indexOf('  comment:'));
  expect(comment).toContain('environment: agents');
  expect(comment).toContain('permission-issues: write');
  expect(comment).toContain('MODE: comment');
  expect(w.match(/environment:/g)).toHaveLength(1);
  // Production check's name, as production-hold.yml wakes on it.
  expect(yml('production-check.yml')).toMatch(/^name: Production check$/m);
});

test('production-hold.yml: concurrency is per job, so a filtered event never replaces a pending lift', () => {
  const w = yml('production-hold.yml');
  expect(w).not.toMatch(/^concurrency:/m);
  const job = (name: string) => w.slice(w.indexOf(`\n  ${name}:\n`), w.indexOf('\n    steps:', w.indexOf(`\n  ${name}:\n`)));
  expect(job('decide')).not.toContain('concurrency:');
  expect(job('policy')).toMatch(/concurrency:\n\s+group: production-hold-policy\n\s+cancel-in-progress: false/);
  expect(job('lift')).toMatch(/concurrency:\n\s+group: production-hold-lift\n\s+cancel-in-progress: false/);
  expect(job('comment')).toMatch(/concurrency:\n\s+group: production-hold-comment-\$\{\{ github\.event\.issue\.number \}\}\n\s+cancel-in-progress: false/);
});

test('the dispatcher and status workflows check out .github/policy beside .github/agents', () => {
  const d = yml('dispatcher.yml');
  // event and fill for the hold; slack (#920) for people.json and channels.json; slack-due (#923) for people.json;
  // health (#1295) and canary-watch (#1290) for channels.json.
  expect(d.match(/sparse-checkout: \|\n\s+\.github\/agents\n\s+\.github\/policy/g)).toHaveLength(6);
  expect(yml('status.yml')).toMatch(/sparse-checkout: \|\n\s+\.github\/agents\n\s+\.github\/policy/);
  // hold.ts stays inside .github/policy, which policy.yml checks out alone.
  const src = readFileSync('.github/policy/hold.ts', 'utf8');
  expect(src.match(/^import .* from '([^']+)'/gm)).toEqual(["import { PRODUCTION_RED } from './policy.ts'"]);
});
