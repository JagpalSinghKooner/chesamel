import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PREVIEW_JOB, PREVIEW_TIMEOUT_STEP, PREVIEW_WAIT_MINUTES, RETRY_PREVIEW, deployRetryPlan, previewTimedOut, waitForPreview, type CfRun, type PreviewDeployment } from '../.github/agents/preview-retry.ts';

// #791: CI waited up to 20 minutes for a hung Cloudflare Preview, then the
// whole CI re-ran (#746 lost about 38 minutes). The Project Manager's answer
// (option A, 7 Dec 2026): wait at most 10 minutes, then the review gate (from
// main) retries the Cloudflare deployment for that commit with
// CLOUDFLARE_API_TOKEN and re-runs the CI once; the token never reaches pull
// request code.

const yml = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');
/** One job's block, from its key to the next job's. */
function job(file: string, name: string) {
  const text = yml(file);
  const at = text.indexOf(`\n  ${name}:\n`);
  expect(at, `${file} has a ${name} job`).toBeGreaterThan(-1);
  const next = text.slice(at + 1).search(/\n {2}[a-z-]+:\n/);
  return next < 0 ? text.slice(at) : text.slice(at, at + 1 + next);
}
const steps = (block: string) => block.split(/\n {6}- /).slice(1);
const parity = job('ci.yml', 'preview-parity');
const waitStep = steps(parity).find((s) => s.startsWith('name: Wait for the Cloudflare Preview'))!;
const SHA = 'abcdef1234567890abcdef1234567890abcdef12';

// ---------------------------------------------------------------------------
// The rules.

test.describe('rules', () => {
  test('the wait is 30 minutes (#1063)', () => {
    expect(PREVIEW_WAIT_MINUTES).toBe(30);
    expect(RETRY_PREVIEW).toBe('retry-preview');
  });

  test('only the marked step failing in the parity job counts as the Preview timing out', () => {
    const marked = { name: PREVIEW_JOB, steps: [{ name: 'Wait for the Cloudflare Preview', conclusion: 'success' }, { name: PREVIEW_TIMEOUT_STEP, conclusion: 'failure' }] };
    expect(previewTimedOut([{ name: 'Build and test', steps: [] }, marked])).toBe(true);
    // A healthy deploy: the marked step is skipped.
    expect(previewTimedOut([{ ...marked, steps: [{ name: PREVIEW_TIMEOUT_STEP, conclusion: 'skipped' }] }])).toBe(false);
    // Any other red (a red deploy, a parity failure, a test shard) is a plain re-run.
    expect(previewTimedOut([{ name: PREVIEW_JOB, steps: [{ name: 'Wait for the Cloudflare Preview', conclusion: 'failure' }] }])).toBe(false);
    expect(previewTimedOut([{ name: 'Shard 1', steps: [{ name: PREVIEW_TIMEOUT_STEP, conclusion: 'failure' }] }])).toBe(false);
    expect(previewTimedOut([])).toBe(false);
    expect(previewTimedOut(undefined)).toBe(false);
  });

  const dep = (over: Partial<PreviewDeployment>): PreviewDeployment => ({
    id: 'd1',
    environment: 'preview',
    created_on: '2026-12-07T10:00:00Z',
    deployment_trigger: { metadata: { commit_hash: SHA } },
    latest_stage: { name: 'build', status: 'active' },
    ...over,
  });

  test("retries the newest Preview deployment of the commit", () => {
    const plan = deployRetryPlan(
      [dep({ id: 'old', created_on: '2026-12-07T09:00:00Z' }), dep({ id: 'new' }), dep({ id: 'other', deployment_trigger: { metadata: { commit_hash: 'f'.repeat(40) } }, created_on: '2026-12-07T11:00:00Z' }), dep({ id: 'prod', environment: 'production', created_on: '2026-12-07T12:00:00Z' })],
      SHA,
    );
    expect(plan).toEqual({ do: 'retry', id: 'new', stage: 'build active' });
  });

  test('a deployment that has deployed since, or none at all, is not retried', () => {
    const done = deployRetryPlan([dep({ latest_stage: { name: 'deploy', status: 'success' } })], SHA);
    expect(done.do).toBe('skip');
    expect((done as { why: string }).why).toContain('has deployed since');
    const none = deployRetryPlan([], SHA);
    expect(none).toEqual({ do: 'skip', why: 'no Cloudflare Preview deployment of abcdef1 was found, so there was nothing to retry' });
    // A failed deploy is retried.
    expect(deployRetryPlan([dep({ latest_stage: { name: 'deploy', status: 'failure' } })], SHA).do).toBe('retry');
  });
});

// ---------------------------------------------------------------------------
// CI's wait (#1063: preview-wait.ts, waitForPreview in preview-retry.ts).

const GREEN = { status: 'completed', conclusion: 'success', output: { summary: 'Deployment complete\nhttps://1a2b3c4d.chesamel.pages.dev\n' } };

/** Runs the wait on one commit, each poll answering the next reading (the last repeating); `expired` starts past the deadline. */
async function runWait(answers: CfRun[], opts: { expired?: boolean } = {}) {
  let calls = 0;
  let clock = 0;
  const result = await waitForPreview({
    candidates: [SHA],
    checks: async () => [answers[Math.min(calls++, answers.length - 1)]].filter((a) => Object.keys(a).length) as CfRun[],
    sleep: async (ms) => void (clock += ms),
    now: () => (opts.expired ? clock + PREVIEW_WAIT_MINUTES * 60_000 : clock),
  });
  return { result, calls };
}

test.describe("CI's Preview wait", () => {
  test('a healthy deploy is unaffected: the Preview URL, no timeout', async () => {
    const r = await runWait([{} as CfRun, { status: 'in_progress', conclusion: null }, GREEN]);
    expect(r.result).toEqual({ up: 'https://1a2b3c4d.chesamel.pages.dev' });
    expect(r.calls).toBe(3);
  });

  test(`a deploy still going at ${PREVIEW_WAIT_MINUTES} minutes marks the timeout, for the next step to fail`, async () => {
    const r = await runWait([{ status: 'in_progress', conclusion: null }], { expired: true });
    expect('timedOut' in r.result && r.result.timedOut).toContain(`in_progress on abcdef1, still, after ${PREVIEW_WAIT_MINUTES} minutes`);
  });

  test('a deploy that finished green just at the cap still counts as up', async () => {
    const r = await runWait([GREEN], { expired: true });
    expect(r.result).toEqual({ up: 'https://1a2b3c4d.chesamel.pages.dev' });
  });

  test('a red deploy fails at once, without the timeout mark', async () => {
    const r = await runWait([{ status: 'completed', conclusion: 'failure' }]);
    expect(r.result).toEqual({ red: 'Cloudflare Pages deploy concluded failure on abcdef1' });
  });

  test('the marked step follows the wait, fails only on the mark, and the parity check is skipped after it', () => {
    const all = steps(parity);
    const at = all.findIndex((s) => s.startsWith(`name: ${PREVIEW_TIMEOUT_STEP}\n`));
    expect(yml('ci.yml')).toContain(`name: ${PREVIEW_JOB}\n`);
    expect(at).toBe(all.indexOf(waitStep) + 1);
    expect(waitStep).toContain('run: node .github/agents/preview-wait.ts');
    expect(waitStep).toContain('GITHUB_TOKEN: ${{ github.token }}');
    const marked = all[at];
    expect(marked).toContain("if: steps.preview.outputs.timed_out == 'true'");
    expect(marked).toContain('exit 1');
    expect(marked).toContain('::error::');
    expect(marked).not.toMatch(/secrets\.|GH_TOKEN/);
    const check = all.find((s) => s.startsWith('name: Check URL parity against the Preview'))!;
    expect(check).not.toMatch(/always\(\)|failure\(\)/);
  });
});

// ---------------------------------------------------------------------------
// review.yml: the retry runs from main, and the Cloudflare token goes nowhere else.

test.describe('the review workflow', () => {
  const retry = job('review.yml', 'preview-retry');

  test('preview-retry runs only on the gate saying retry-preview, from main, in the agents environment', () => {
    expect(retry).toContain('needs: gate');
    expect(retry).toContain(`if: needs.gate.outputs.go == '${RETRY_PREVIEW}'`);
    expect(retry).toContain('environment: agents');
    expect(retry).toMatch(/permissions:\n\s+actions: write[^\n]*\n\s+steps:/);
    expect(retry).toContain('ref: main');
    expect(retry).toContain('run: node .github/agents/preview-retry-run.ts');
    expect(retry).not.toMatch(/npm (ci|install)|npx |pr\/|head\.sha|head_ref/);
    expect(retry).toMatch(/timeout-minutes: 70/);
    expect(job('review.yml', 'gate')).toContain('ci_run: ${{ steps.gate.outputs.ci_run }}');
    expect(job('review.yml', 'gate')).not.toMatch(/secrets\.|environment:/);
  });

  test('the Cloudflare token is used only by the production rollback and the Preview retry', () => {
    const uses = readdirSync('.github/workflows')
      .filter((f) => f.endsWith('.yml'))
      .flatMap((f) => (yml(f).match(/secrets\.CLOUDFLARE_API_TOKEN/g) ?? []).map(() => f));
    expect(uses.sort()).toEqual(['production-check.yml', 'review.yml']);
    expect(retry).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}');
    expect(yml('ci.yml')).not.toMatch(/secrets\./);
  });
});

// ---------------------------------------------------------------------------
// The gate and the retry script, each run for real with fetch() stubbed.

interface Route {
  match: string;
  method?: string;
  status?: number;
  body?: unknown;
}

function run(script: string, env: Record<string, string>, routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'preview-retry-'));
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
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, path, auth: (init.headers ?? {}).authorization ?? '' }) + '\\n');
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
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as { method: string; path: string; auth: string });
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, summary: readFileSync(summary, 'utf8'), output: readFileSync(output, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const PULL = { number: 5, state: 'open', body: '', changed_files: 1, labels: [], user: { login: 'chesamel-bot[bot]' }, head: { sha: 'h1', ref: '5-x', repo: { full_name: 'owner/repo' } }, base: { sha: 'b1', ref: 'main' } };
const RERUN = '/actions/runs/11/rerun-failed-jobs';
const TIMED_OUT_JOBS = { jobs: [{ name: PREVIEW_JOB, steps: [{ name: 'Wait for the Cloudflare Preview', conclusion: 'success' }, { name: PREVIEW_TIMEOUT_STEP, conclusion: 'failure' }] }] };

function gate(jobs: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'preview-retry-event-'));
  try {
    const event = join(dir, 'event.json');
    writeFileSync(event, JSON.stringify({ workflow_run: { id: 11, event: 'pull_request', conclusion: 'failure', run_attempt: 1, head_sha: 'h1', head_repository: { full_name: 'owner/repo' }, pull_requests: [{ number: 5 }] } }));
    return run('.github/agents/review-gate.ts', { GITHUB_EVENT_NAME: 'workflow_run', GITHUB_EVENT_PATH: event }, [
      { match: '/actions/runs/11/jobs', body: jobs },
      { method: 'POST', match: RERUN, status: 201, body: {} },
      { match: '/pulls/5', body: PULL },
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe('the gate', () => {
  test("a first attempt whose Preview wait ran out hands over to preview-retry, and doesn't re-run CI itself", () => {
    const r = gate(TIMED_OUT_JOBS);
    expect(r.status, r.out).toBe(0);
    expect(r.output).toContain('go=retry-preview');
    expect(r.output).toContain('ci_run=11');
    expect(r.output).toContain('sha=h1');
    expect(r.output).toContain('pr=5');
    expect(r.calls.some((c) => c.method === 'POST')).toBe(false);
    expect(r.summary).toContain("Preview wait ran out");
  });

  test('any other red first attempt is re-run once, as before (Q7)', () => {
    const r = gate({ jobs: [{ name: PREVIEW_JOB, steps: [{ name: 'Check URL parity against the Preview', conclusion: 'failure' }, { name: PREVIEW_TIMEOUT_STEP, conclusion: 'skipped' }] }] });
    expect(r.status, r.out).toBe(0);
    expect(r.output).toContain('go=skip');
    expect(r.calls.filter((c) => c.method === 'POST' && c.path === RERUN)).toHaveLength(1);
  });

  test('a jobs list it cannot read is a plain re-run', () => {
    const r = gate('not json');
    expect(r.status, r.out).toBe(0);
    expect(r.output).toContain('go=skip');
    expect(r.calls.filter((c) => c.method === 'POST' && c.path === RERUN)).toHaveLength(1);
  });
});

const CF = '/client/v4/accounts/acc/pages/projects/proj';
const CF_ENV = { SHA, CI_RUN: '11', PR: '5', CLOUDFLARE_API_TOKEN: 'cf-token', CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_PAGES_PROJECT: 'proj' };
const HUNG = { id: 'dep-1', short_id: 'dep1', environment: 'preview', created_on: '2026-12-07T10:00:00Z', deployment_trigger: { metadata: { commit_hash: SHA } }, latest_stage: { name: 'deploy', status: 'active' } };

test.describe('the retry', () => {
  test('retries the commit\'s Preview deployment with the Cloudflare token, then re-runs CI once', () => {
    const r = run('.github/agents/preview-retry-run.ts', CF_ENV, [
      { match: `${CF}/deployments?env=preview`, body: { success: true, result: [HUNG] } },
      { method: 'POST', match: `${CF}/deployments/dep-1/retry`, body: { success: true, result: {} } },
      { method: 'POST', match: RERUN, status: 201, body: {} },
    ]);
    expect(r.status, r.out).toBe(0);
    const posts = r.calls.filter((c) => c.method === 'POST');
    expect(posts.map((c) => c.path)).toEqual([`${CF}/deployments/dep-1/retry`, RERUN]);
    // The Cloudflare token goes only to Cloudflare, GitHub's only to GitHub.
    for (const c of r.calls) expect(c.auth).toBe(c.path.startsWith('/client/v4/') ? 'Bearer cf-token' : 'Bearer gh-token');
    expect(r.summary).toContain('asked Cloudflare to retry Preview deployment dep-1');
    expect(r.summary).toContain('re-ran CI run 11');
  });

  test('a Cloudflare error, or no deployment to retry, still re-runs CI once', () => {
    const refused = run('.github/agents/preview-retry-run.ts', CF_ENV, [
      { match: `${CF}/deployments?env=preview`, status: 403, body: { success: false, errors: [{ code: 10000, message: 'Authentication error' }] } },
      { method: 'POST', match: RERUN, status: 201, body: {} },
    ]);
    expect(refused.status, refused.out).toBe(0);
    expect(refused.summary).toContain('retrying the deploy failed: Cloudflare API GET');
    expect(refused.calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([RERUN]);

    const none = run('.github/agents/preview-retry-run.ts', CF_ENV, [
      { match: `${CF}/deployments?env=preview`, body: { success: true, result: [] } },
      { method: 'POST', match: RERUN, status: 201, body: {} },
    ]);
    expect(none.status, none.out).toBe(0);
    expect(none.summary).toContain('nothing to retry');
    expect(none.calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([RERUN]);
  });

  test('missing Cloudflare secrets call no Cloudflare and still re-run CI', () => {
    const r = run('.github/agents/preview-retry-run.ts', { ...CF_ENV, CLOUDFLARE_API_TOKEN: '' }, [{ method: 'POST', match: RERUN, status: 201, body: {} }]);
    expect(r.status, r.out).toBe(0);
    expect(r.summary).toContain('the Cloudflare secrets are missing');
    expect(r.calls.map((c) => c.path)).toEqual([RERUN]);
  });

  test('a CI run already re-running counts as done (#474); any other refusal is red', () => {
    const already = run('.github/agents/preview-retry-run.ts', { ...CF_ENV, CLOUDFLARE_API_TOKEN: '' }, [
      { method: 'POST', match: RERUN, status: 403, body: { message: 'This workflow is already running', status: '403' } },
    ]);
    expect(already.status, already.out).toBe(0);
    expect(already.summary).toContain('already re-running (#474)');
    const refused = run('.github/agents/preview-retry-run.ts', { ...CF_ENV, CLOUDFLARE_API_TOKEN: '' }, [
      { method: 'POST', match: RERUN, status: 403, body: { message: 'Resource not accessible by integration', status: '403' } },
    ]);
    expect(refused.status).not.toBe(0);
  });
});
