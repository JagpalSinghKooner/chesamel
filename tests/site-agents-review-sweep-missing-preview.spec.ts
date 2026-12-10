import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { BOT, PROJECT_MANAGER } from '../.github/agents/engine';
import { JOBS as APP_JOBS } from '../.github/agents/apps';
import {
  MISSING_PREVIEW_MINUTES,
  missingComment,
  missingMarker,
  missingMarks,
  missingPreviewAction,
  missingState,
  needsParent,
  previewMissing,
  reviewRunPull,
  sweepAction,
  type CheckRun,
  type SweepPull,
} from '../.github/agents/review-rules';
import { GREEN_CHECKS } from '../.github/agents/review-fixtures';

// #1226: #1146 sat about 15 hours with no `Cloudflare Pages` check on its head
// at all, so nothing reviewed or retried it and it held a Site lane slot all
// night. The Settled decisions: the sweep finds such a head (CI finished 30 or
// more minutes ago); retries the Preview once per head through `preview-retry`;
// 30 minutes later, on an `agent-pr` pull request, starts a `rebase` run once
// per head; 30 minutes after that on the rebase head, `needs-human` on the
// ticket and the pull request with one comment @mentioning the Project
// Manager. A pull request that isn't `agent-pr` gets the retry and the comment
// alone. No `cron:` line.

const SHA = 'abcdef1234567890abcdef1234567890abcdef12';
const OLD = '1111111111111111111111111111111111111111';
const NOW = Date.parse('2026-12-10T12:00:00Z');
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const NO_PREVIEW: CheckRun[] = GREEN_CHECKS.filter((c) => c.name !== 'Cloudflare Pages');
const FRESH = { retriedAt: null, rebased: false, rebasedAt: null, reported: false };

const pull = (over: Partial<SweepPull> = {}): SweepPull => ({
  number: 1146,
  author: BOT,
  fork: false,
  ci: { id: 11, status: 'completed', conclusion: 'success', attempt: 1, finishedAt: ago(MISSING_PREVIEW_MINUTES) },
  reviewed: false,
  running: false,
  checks: NO_PREVIEW,
  agentPr: true,
  missing: FRESH,
  ...over,
});

// ---------------------------------------------------------------------------
// The rules.

test.describe('which heads have a missing Preview (decision 1)', () => {
  test('CI finished 30 minutes ago or more and no `Cloudflare Pages` check at all', () => {
    expect(MISSING_PREVIEW_MINUTES).toBe(30);
    expect(previewMissing(pull(), NOW)).toBe(true);
  });

  test('not under 30 minutes, not with any `Cloudflare Pages` check, not when no Preview is needed, not while CI runs', () => {
    expect(previewMissing(pull({ ci: { id: 11, status: 'completed', conclusion: 'success', attempt: 1, finishedAt: ago(29) } }), NOW)).toBe(false);
    expect(previewMissing(pull({ checks: [...NO_PREVIEW, { name: 'Cloudflare Pages', status: 'queued', conclusion: null }] }), NOW)).toBe(false);
    expect(previewMissing(pull({ checks: GREEN_CHECKS }), NOW)).toBe(false);
    expect(previewMissing(pull({ previewFree: true }), NOW)).toBe(false);
    expect(previewMissing(pull({ ci: { id: 11, status: 'in_progress', conclusion: null, attempt: 1, finishedAt: ago(60) } }), NOW)).toBe(false);
    expect(previewMissing(pull({ ci: null }), NOW)).toBe(false);
  });
});

test.describe('the steps, once per head', () => {
  test('first the retry (decision 2)', () => {
    expect(sweepAction(pull(), NOW)).toEqual({ do: 'missing-preview', step: 'retry' });
    expect(sweepAction(pull({ agentPr: false }), NOW)).toEqual({ do: 'missing-preview', step: 'retry' });
  });

  test('under 30 minutes after the retry: waits', () => {
    const a = sweepAction(pull({ missing: { ...FRESH, retriedAt: ago(29) } }), NOW);
    expect(a.do).toBe('skip');
  });

  test('30 minutes after the retry: a rebase on an `agent-pr` pull request (decision 3)', () => {
    expect(sweepAction(pull({ missing: { ...FRESH, retriedAt: ago(30) } }), NOW)).toEqual({ do: 'missing-preview', step: 'rebase' });
  });

  test('30 minutes after the retry on a pull request that isn\'t `agent-pr`: the report, never a rebase (decision 5)', () => {
    expect(sweepAction(pull({ agentPr: false, missing: { ...FRESH, retriedAt: ago(30) } }), NOW)).toEqual({ do: 'missing-preview', step: 'report' });
  });

  test('the rebase head is retried once too, then reported 30 minutes later (decision 4)', () => {
    expect(sweepAction(pull({ missing: { ...FRESH, rebased: true } }), NOW)).toEqual({ do: 'missing-preview', step: 'retry' });
    expect(sweepAction(pull({ missing: { ...FRESH, rebased: true, retriedAt: ago(10) } }), NOW).do).toBe('skip');
    expect(sweepAction(pull({ missing: { ...FRESH, rebased: true, retriedAt: ago(30) } }), NOW)).toEqual({ do: 'missing-preview', step: 'report' });
  });

  test('a rebase that pushed nothing (the same head): reported 30 minutes after the rebase, not the retry', () => {
    const missing = { ...FRESH, retriedAt: ago(70), rebased: true, rebasedAt: ago(20) };
    expect(sweepAction(pull({ missing }), NOW).do).toBe('skip');
    expect(sweepAction(pull({ missing: { ...missing, rebasedAt: ago(30) } }), NOW)).toEqual({ do: 'missing-preview', step: 'report' });
  });

  test('after the report, nothing more on that head', () => {
    expect(sweepAction(pull({ missing: { ...FRESH, retriedAt: ago(90), rebased: true, reported: true } }), NOW).do).toBe('skip');
  });

  test("marks it couldn't read: nothing", () => {
    expect(sweepAction(pull({ missing: null }), NOW).do).toBe('skip');
    expect(missingPreviewAction(pull({ missing: undefined }), NOW)?.do).toBe('skip');
  });

  test('a Preview-down second attempt with no check at all takes the same steps; one with a check still waits (#1063)', () => {
    const redParity = [...NO_PREVIEW.filter((c) => c.name !== 'URL parity on Preview'), { name: 'URL parity on Preview', status: 'completed', conclusion: 'failure' }];
    const ci = { id: 11, status: 'completed', conclusion: 'failure', attempt: 2, finishedAt: ago(30) };
    expect(sweepAction(pull({ ci, checks: redParity, previewDown: true }), NOW)).toEqual({ do: 'missing-preview', step: 'retry' });
    const queued = [...redParity, { name: 'Cloudflare Pages', status: 'queued', conclusion: null }];
    expect(sweepAction(pull({ ci, checks: queued, previewDown: true }), NOW).do).toBe('skip');
  });

  test('the skips still come first, and a red check is still reviewed (a fix round makes a new head)', () => {
    expect(sweepAction(pull({ running: true }), NOW).do).toBe('skip');
    expect(sweepAction(pull({ author: 'someone-else' }), NOW).do).toBe('skip');
    expect(sweepAction(pull({ fork: true }), NOW).do).toBe('skip');
    const red = [...NO_PREVIEW.filter((c) => c.name !== 'Build and test'), { name: 'Build and test', status: 'completed', conclusion: 'failure' }];
    expect(sweepAction(pull({ checks: red, ci: { id: 11, status: 'completed', conclusion: 'failure', attempt: 2, finishedAt: ago(30) } }), NOW)).toEqual({ do: 'review' });
  });
});

test.describe('the marks', () => {
  const comment = (body: string, at: string, login = BOT) => ({ user: { login }, body, created_at: at });

  test("only chesamel-bot's marked comments count", () => {
    const marks = missingMarks([
      comment(`${missingMarker('retry', SHA)}\nCloudflare posted no check`, ago(40)),
      comment(`${missingMarker('report', SHA)}\nfake`, ago(1), 'someone-else'),
      comment('no marker here', ago(1)),
    ]);
    expect(marks).toEqual([{ step: 'retry', sha: SHA, at: ago(40) }]);
  });

  test('a rebase marked on the head itself, or on its first parent, makes it the rebase head', () => {
    const marks = missingMarks([comment(missingMarker('retry', OLD), ago(90)), comment(missingMarker('rebase', OLD), ago(60))]);
    expect(needsParent(marks, SHA)).toBe(true);
    expect(needsParent(marks, OLD)).toBe(false);
    expect(missingState(marks, SHA, OLD)).toEqual({ retriedAt: null, rebased: true, rebasedAt: null, reported: false });
    expect(missingState(marks, SHA, 'f'.repeat(40))).toEqual({ retriedAt: null, rebased: false, rebasedAt: null, reported: false });
    expect(missingState(marks, OLD, null)).toEqual({ retriedAt: ago(90), rebased: true, rebasedAt: ago(60), reported: false });
  });
});

test.describe('the comments', () => {
  test('each starts with its marker; only the report @mentions the Project Manager', () => {
    for (const step of ['retry', 'rebase', 'report'] as const) {
      const body = missingComment({ step, sha: SHA, ticket: 1125, run: 'https://run' });
      expect(body.startsWith(missingMarker(step, SHA))).toBe(true);
      expect(body.includes(`@${PROJECT_MANAGER}`)).toBe(step === 'report');
      expect(missingMarks([{ user: { login: BOT }, body, created_at: ago(0) }])).toEqual([{ step, sha: SHA, at: ago(0) }]);
    }
  });

  test("the report names the ticket's `needs-human` only when there is one", () => {
    expect(missingComment({ step: 'report', sha: SHA, ticket: 1125, run: 'r' })).toContain('`needs-human` is on #1125');
    expect(missingComment({ step: 'report', sha: SHA, ticket: null, run: 'r' })).not.toContain('needs-human');
  });
});

test('review runs for a missing Preview name their pull request, so the sweep sees them in flight', () => {
  expect(reviewRunPull('Agent review: #1146 preview')).toBe(1146);
});

// ---------------------------------------------------------------------------
// The scripts, each run for real with fetch() stubbed.

interface Route {
  match: string;
  method?: string;
  status?: number;
  body?: unknown;
}
interface Call {
  method: string;
  path: string;
  body: unknown;
}

function run(script: string, env: Record<string, string>, routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'missing-preview-'));
  try {
    const log = join(dir, 'calls.log');
    const summary = join(dir, 'summary.md');
    const output = join(dir, 'output');
    for (const f of [log, summary, output]) writeFileSync(f, '');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method ?? 'GET';
  const path = url.pathname.replace('/repos/owner/repo', '');
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, path: path + url.search, body: init.body ? JSON.parse(init.body) : null }) + '\\n');
  const r = routes.find((r) => (r.method ?? 'GET') === method && (path + url.search).startsWith(r.match)) ?? { body: method === 'GET' ? [] : {} };
  const status = r.status ?? 200;
  return new Response(status === 204 ? null : JSON.stringify(r.body ?? {}), { status, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve(script)], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'gh-token', GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output, ...env },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Call);
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, summary: readFileSync(summary, 'utf8'), output: readFileSync(output, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const posts = (calls: Call[]) => calls.filter((c) => c.method === 'POST');
const LONG_AGO = '2026-01-01T00:00:00Z';
const asCheckRuns = (checks: CheckRun[]) => ({ check_runs: checks.map((c) => ({ name: c.name, status: c.status, conclusion: c.conclusion, output: { summary: '' } })) });
const DISPATCH = '/actions/workflows/review.yml/dispatches';
const markComment = (step: 'retry' | 'rebase' | 'report', sha: string, at: string, login = BOT) => ({ user: { login }, body: `${missingMarker(step, sha)}\ntext`, created_at: at });

function sweep(comments: unknown[], opts: { labels?: string[]; checks?: CheckRun[]; parent?: string } = {}) {
  return run('.github/agents/review-sweep.ts', {}, [
    { match: '/pulls?state=open', body: [{ number: 1146, user: { login: BOT }, labels: (opts.labels ?? ['agent-pr']).map((name) => ({ name })), head: { sha: SHA, repo: { full_name: 'owner/repo' } } }] },
    { match: '/actions/workflows/review.yml/runs', body: { workflow_runs: [] } },
    { match: '/actions/workflows/usage-limit-wait.yml/runs', body: { workflow_runs: [] } },
    { match: '/actions/workflows/ci.yml/runs', body: { workflow_runs: [{ id: 11, status: 'completed', conclusion: 'success', run_attempt: 1, display_title: 'CI', updated_at: LONG_AGO, created_at: LONG_AGO }] } },
    { match: `/commits/${SHA}/check-runs`, body: asCheckRuns(opts.checks ?? NO_PREVIEW) },
    { match: `/commits/${SHA}`, body: { sha: SHA, parents: [{ sha: opts.parent ?? OLD }], files: [{ filename: 'src/pages/index.astro' }] } },
    { match: '/pulls/1146/files', body: [{ filename: 'src/pages/index.astro' }] },
    { match: '/issues/1146/comments', body: comments },
    { method: 'POST', match: DISPATCH, status: 204 },
  ]);
}

test.describe('the sweep', () => {
  test('a head with no `Cloudflare Pages` check and no mark: starts review.yml for the retry', () => {
    const r = sweep([]);
    expect(r.status, r.out).toBe(0);
    expect(posts(r.calls)).toEqual([{ method: 'POST', path: DISPATCH, body: { ref: 'main', inputs: { pr: '1146', missing_preview: 'retry' } } }]);
    expect(r.summary).toContain('`retry` step (#1226)');
  });

  test('retried long ago on an `agent-pr` pull request: the rebase; on any other: the report', () => {
    const marks = [markComment('retry', SHA, LONG_AGO)];
    expect(posts(sweep(marks).calls)[0].body).toEqual({ ref: 'main', inputs: { pr: '1146', missing_preview: 'rebase' } });
    expect(posts(sweep(marks, { labels: [] }).calls)[0].body).toEqual({ ref: 'main', inputs: { pr: '1146', missing_preview: 'report' } });
  });

  test("the rebase head (its first parent was marked rebased), retried long ago: the report; someone else's marks count for nothing", () => {
    const r = sweep([markComment('retry', OLD, LONG_AGO), markComment('rebase', OLD, LONG_AGO), markComment('retry', SHA, LONG_AGO)]);
    expect(posts(r.calls)[0].body).toEqual({ ref: 'main', inputs: { pr: '1146', missing_preview: 'report' } });
    const fake = sweep([markComment('retry', SHA, LONG_AGO, 'someone-else')]);
    expect(posts(fake.calls)[0].body).toEqual({ ref: 'main', inputs: { pr: '1146', missing_preview: 'retry' } });
  });

  test('reported: starts nothing; a head with its Preview reads no comments', () => {
    const r = sweep([markComment('retry', SHA, LONG_AGO), markComment('report', SHA, LONG_AGO)]);
    expect(posts(r.calls)).toEqual([]);
    const withPreview = sweep([], { checks: GREEN_CHECKS });
    expect(withPreview.calls.some((c) => c.path.startsWith('/issues/1146/comments'))).toBe(false);
  });
});

const PULL = (labels: string[] = ['agent-pr']) => ({
  number: 1146,
  state: 'open',
  body: 'Ticket: #1125',
  changed_files: 1,
  labels: labels.map((name) => ({ name })),
  user: { login: BOT },
  head: { sha: SHA, ref: '1125-x', repo: { full_name: 'owner/repo' } },
  base: { sha: 'b1', ref: 'main' },
});

function gate(inputs: Record<string, string>, cfRuns: unknown[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'missing-preview-event-'));
  try {
    const event = join(dir, 'event.json');
    writeFileSync(event, JSON.stringify({ inputs }));
    return run('.github/agents/review-gate.ts', { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_EVENT_PATH: event }, [
      { match: '/pulls/1146', body: PULL() },
      { match: `/commits/${SHA}/check-runs`, body: { check_runs: cfRuns } },
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe('the gate', () => {
  test('says missing-preview with the step, the ticket and agent_pr, and re-runs nothing', () => {
    const r = gate({ pr: '1146', missing_preview: 'rebase' });
    expect(r.status, r.out).toBe(0);
    for (const line of ['go=missing-preview', 'step=rebase', 'pr=1146', `sha=${SHA}`, 'ticket=1125', 'agent_pr=true']) expect(r.output).toContain(line);
    expect(posts(r.calls)).toEqual([]);
    expect(r.calls.some((c) => c.path.startsWith('/actions/'))).toBe(false);
  });

  test('a `Cloudflare Pages` check posted since, or an unknown step: skips', () => {
    expect(gate({ pr: '1146', missing_preview: 'retry' }, [{ name: 'Cloudflare Pages', status: 'queued' }]).output).toContain('go=skip');
    expect(gate({ pr: '1146', missing_preview: 'merge' }).output).toContain('go=skip');
  });
});

function job(env: Record<string, string>, comments: unknown[] = []) {
  return run('.github/agents/missing-preview.ts', { DISPATCH_TOKEN: 'job-token', PR_NUMBER: '1146', SHA, TICKET: '1125', AGENT_PR: 'true', RUN_URL: 'https://run', ...env }, [
    { match: '/pulls/1146', body: PULL() },
    { match: '/issues/1146/comments', method: 'GET', body: comments },
    { match: '/issues/1146/comments', method: 'POST', status: 201, body: {} },
    { match: '/issues/', method: 'POST', status: 200, body: [] },
    { match: '/issues/1125/labels/in-progress', method: 'DELETE', status: 200, body: [] },
    { match: '/dispatches', method: 'POST', status: 204 },
  ]);
}

test.describe('the missing-preview job', () => {
  test('retry: one marked comment, nothing else', () => {
    const r = job({ STEP: 'retry', RETRY: 'success' });
    expect(r.status, r.out).toBe(0);
    expect(posts(r.calls).map((c) => c.path)).toEqual(['/issues/1146/comments']);
    expect((posts(r.calls)[0].body as { body: string }).body.startsWith(missingMarker('retry', SHA))).toBe(true);
  });

  test("rebase: the marked comment, then the ticket's Role in mode `rebase`, never a fix round", () => {
    const r = job({ STEP: 'rebase' });
    expect(r.status, r.out).toBe(0);
    expect(posts(r.calls).map((c) => c.path)).toEqual(['/issues/1146/comments', '/dispatches']);
    expect(posts(r.calls)[1].body).toMatchObject({ client_payload: { kind: 'rebase', ticket: 1125, actor: BOT, message: '1146' } });
  });

  test('report on an `agent-pr` pull request: one comment, `needs-human` on the ticket and the pull request, the slot freed', () => {
    const r = job({ STEP: 'report' });
    expect(r.status, r.out).toBe(0);
    expect(posts(r.calls).map((c) => c.path)).toEqual(['/issues/1146/comments', '/issues/1125/labels', '/issues/1146/labels', '/dispatches']);
    expect(posts(r.calls)[1].body).toEqual({ labels: ['needs-human'] });
    expect(posts(r.calls)[3].body).toMatchObject({ client_payload: { kind: 'freed', ticket: 1125 } });
    expect((posts(r.calls)[0].body as { body: string }).body).toContain(`@${PROJECT_MANAGER}`);
  });

  test("report on any other pull request: the comment alone, no label (decision 5); a rebase there becomes the report", () => {
    for (const step of ['report', 'rebase']) {
      const r = job({ STEP: step, AGENT_PR: 'false' });
      expect(r.status, r.out).toBe(0);
      expect(posts(r.calls).map((c) => c.path)).toEqual(['/issues/1146/comments']);
      expect((posts(r.calls)[0].body as { body: string }).body.startsWith(missingMarker('report', SHA))).toBe(true);
    }
  });

  test('a step already marked on the head, or a head that moved: nothing', () => {
    expect(posts(job({ STEP: 'rebase' }, [markComment('rebase', SHA, LONG_AGO)]).calls)).toEqual([]);
    expect(posts(job({ STEP: 'rebase', SHA: OLD }).calls)).toEqual([]);
  });
});

test.describe('preview-retry-run.ts for a missing Preview', () => {
  test('asks Cloudflare (here: no secrets) and re-runs no CI', () => {
    const r = run('.github/agents/preview-retry-run.ts', { SHA, PR: '1146', CI_RUN: '', MISSING_PREVIEW: 'true' }, []);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => c.path.includes('rerun'))).toEqual([]);
    expect(r.summary).toContain('no CI re-run');
  });
});

// ---------------------------------------------------------------------------
// The workflows.

test.describe('the workflows', () => {
  const text = readFileSync('.github/workflows/review.yml', 'utf8');
  const yml = parse(text);

  test('review.yml takes a `missing_preview` input and names the run `preview`', () => {
    expect(yml.on.workflow_dispatch.inputs.missing_preview).toMatchObject({ required: false, type: 'string' });
    expect(yml['run-name']).toContain("inputs.missing_preview && 'preview'");
  });

  test('preview-retry also runs for the retry step, with no CI re-run', () => {
    const job = yml.jobs['preview-retry'];
    expect(job.if).toContain("needs.gate.outputs.go == 'missing-preview' && needs.gate.outputs.step == 'retry'");
    expect(job.steps.at(-1).env.MISSING_PREVIEW).toBe("${{ needs.gate.outputs.go == 'missing-preview' }}");
    expect(yml.jobs.gate.outputs.step).toBe('${{ steps.gate.outputs.step }}');
  });

  test("the missing-preview job: main's code, chesamel-bot's token, only repository_dispatch on its own", () => {
    const job = yml.jobs['missing-preview'];
    expect(job.needs).toEqual(['gate', 'preview-retry']);
    expect(job.if).toBe("always() && needs.gate.outputs.go == 'missing-preview'");
    expect(job.environment).toBe('agents');
    expect(job.permissions).toEqual({ 'contents': 'write' });
    expect(job['timeout-minutes']).toBe(70);
    const checkout = job.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/checkout'));
    expect(checkout.with).toMatchObject({ ref: 'main', 'persist-credentials': false, 'sparse-checkout': '.github/agents' });
    expect(APP_JOBS['review.yml:missing-preview']).toBe('bot');
  });

  test('both sweeps may read the pull request comments the marks are in, and still write nothing but Actions', () => {
    const events = parse(readFileSync('.github/workflows/review-sweep.yml', 'utf8'));
    for (const perms of [yml.jobs.sweep.permissions, events.jobs.sweep.permissions]) {
      expect(perms).toEqual({ actions: 'write', checks: 'read', contents: 'read', 'pull-requests': 'read', issues: 'read' });
    }
  });

  test('no `cron:` line changes (decision 6)', () => {
    expect(text.match(/cron:/g)).toHaveLength(1);
    expect(readFileSync('.github/workflows/review-sweep.yml', 'utf8')).not.toContain('cron:');
  });
});
