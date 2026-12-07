import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { COULD_NOT_RUN_MARKER } from '../.github/agents/review-rules.ts';

// #583 (follow-up from #474): the gate's #371 Policy re-run path, run as a
// script. A could-not-run `Policy check` on a green CI head makes the gate
// re-run its Policy run's failed jobs once; GitHub refusing that with 403
// "already running" (a sweep asked first) counts as done, so the gate stays
// green with `go=skip`. Until now only the source was matched
// (tests/site-agents-policy-retry-safe.spec.ts). The real review-gate.ts runs
// in its own Node process with fetch() stubbed.

interface Route {
  match: string;
  method?: string;
  status?: number;
  body?: unknown;
}
interface Call {
  method: string;
  path: string;
}

const ALREADY = '{"message":"This workflow is already running","documentation_url":"https://docs.github.com/rest/actions/workflow-runs#re-run-failed-jobs-from-a-workflow-run","status":"403"}';
const NOT_ALLOWED = '{"message":"Resource not accessible by integration","status":"403"}';

const PULL = { number: 5, state: 'open', body: 'Ticket: #4', changed_files: 1, labels: [{ name: 'agent-pr' }], user: { login: 'chesamel-bot[bot]' }, head: { sha: 'h1', ref: '4-x', repo: { full_name: 'owner/repo' } }, base: { sha: 'b1', ref: 'main' } };
const POLICY_RUN = 77;
const RERUN = `/actions/runs/${POLICY_RUN}/rerun-failed-jobs`;
const green = (name: string) => ({ name, status: 'completed', conclusion: 'success', output: { summary: '' }, app: { slug: 'github-actions' }, external_id: null });
const CHECKS = {
  check_runs: [
    green('Build and test'),
    green('URL parity on Preview'),
    green('Cloudflare Pages'),
    {
      name: 'Policy check',
      status: 'completed',
      conclusion: 'failure',
      output: { summary: `${COULD_NOT_RUN_MARKER}\nThe policy check could not run: GET /pulls/5: 502` },
      app: { slug: 'chesamel-bot' },
      external_id: String(POLICY_RUN),
    },
  ],
};

/** The gate on CI's green run 11 for #5, whose head's `Policy check` couldn't run (Policy run 77, attempt 1). */
function gate(rerun: Route) {
  const dir = mkdtempSync(join(tmpdir(), 'gate-policy-rerun-'));
  try {
    const log = join(dir, 'calls.log');
    const summary = join(dir, 'summary.md');
    const output = join(dir, 'output');
    const event = join(dir, 'event.json');
    for (const f of [log, summary, output]) writeFileSync(f, '');
    writeFileSync(event, JSON.stringify({ workflow_run: { id: 11, event: 'pull_request', conclusion: 'success', run_attempt: 1, head_sha: 'h1', head_repository: { full_name: 'owner/repo' }, pull_requests: [{ number: 5 }] } }));
    const routes: Route[] = [
      rerun,
      { match: '/pulls/5', body: PULL },
      { match: '/commits/h1/check-runs', body: CHECKS },
      { match: `/actions/runs/${POLICY_RUN}`, body: { id: POLICY_RUN, run_attempt: 1, status: 'completed' } },
    ];
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method ?? 'GET';
  const path = url.pathname.replace('/repos/owner/repo', '');
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, path }) + '\\n');
  const r = routes.find((r) => (r.method ?? 'GET') === method && (path + url.search).startsWith(r.match)) ?? { body: method === 'GET' ? [] : {} };
  const status = r.status ?? 200;
  const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {});
  return new Response(status === 204 ? null : text, { status, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve('.github/agents/review-gate.ts')], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output, GITHUB_EVENT_NAME: 'workflow_run', GITHUB_EVENT_PATH: event },
      encoding: 'utf8',
    });
    const calls: Call[] = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, summary: readFileSync(summary, 'utf8'), output: readFileSync(output, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const reruns = (calls: Call[]) => calls.filter((c) => c.method === 'POST' && c.path === RERUN).length;

test.describe("#583: the gate's #371 Policy re-run, run as a script", () => {
  test('a sweep re-ran the Policy run first: 403 "already running" keeps the gate green with go=skip', () => {
    const r = gate({ method: 'POST', match: RERUN, status: 403, body: ALREADY });
    expect(r.status, r.out).toBe(0);
    expect(reruns(r.calls)).toBe(1);
    expect(r.summary).toContain(`Policy run ${POLICY_RUN} is already re-running (#474), no review until it finishes`);
    expect(r.output).toContain('go=skip');
    expect(r.output).not.toContain('go=review');
    expect(r.output).not.toContain('go=red');
  });

  test('nobody re-ran it: the gate re-runs it once and still says go=skip', () => {
    const r = gate({ method: 'POST', match: RERUN, status: 201, body: {} });
    expect(r.status, r.out).toBe(0);
    expect(reruns(r.calls)).toBe(1);
    expect(r.summary).toContain(`re-ran Policy run ${POLICY_RUN} once (#371)`);
    expect(r.output).toContain('go=skip');
  });

  test('any other refusal still fails the gate', () => {
    const r = gate({ method: 'POST', match: RERUN, status: 403, body: NOT_ALLOWED });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('Resource not accessible by integration');
    expect(r.output).toContain('go=skip');
  });
});
