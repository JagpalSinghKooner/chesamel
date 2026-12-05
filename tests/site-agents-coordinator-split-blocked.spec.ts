import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decode } from '../.github/agents/run-summary';

// #266: the Coordinator has Required steps only in mode `check` (#171 Q1). A
// refused Preview command in a `split` run used to stop the split with
// `needs-human` through #171's backstop; now only `check` stops on it.
// coordinator-apply.ts runs here as the workflow runs it, against a fake fetch.

const COORDINATOR_REF = 'o/r/.github/workflows/role-coordinator.yml@refs/heads/main';
const REFUSAL = "Claude requested permissions to use Bash, but you haven't granted it yet.";
const MEASURE = 'node scripts/measure-live/measure.mjs --base=https://chesamel.pages.dev --tag=preview /';

let dir = '';
let ids = 0;
test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'site-agents-266-'));
});
test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** A run whose only Bash call, the Preview measurement, was refused. */
function refusedRun(): string {
  const id = 'toolu_266';
  return JSON.stringify([
    { type: 'system', subtype: 'init' },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command: MEASURE } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: REFUSAL }] } },
    { type: 'result', subtype: 'success', num_turns: 4, result: 'Answered.', permission_denials: [{ tool_name: 'Bash', tool_use_id: id, tool_input: { command: MEASURE } }] },
  ]);
}

/** The run-summary step on that run, as role-coordinator.yml runs it: its `summary` output. */
function summary(): string {
  const file = join(dir, `exec-${++ids}.json`);
  const out = join(dir, `out-${ids}.txt`);
  writeFileSync(file, refusedRun());
  writeFileSync(out, '');
  const r = spawnSync(process.execPath, ['.github/agents/run-summary-step.ts'], {
    env: { PATH: process.env.PATH ?? '', EXECUTION_FILE: file, GITHUB_OUTPUT: out, GITHUB_WORKFLOW_REF: COORDINATOR_REF },
    encoding: 'utf8',
  });
  expect(r.status, r.stderr).toBe(0);
  return readFileSync(out, 'utf8').match(/^summary=(.*)$/m)![1];
}

const FAKE_FETCH = `data:text/javascript,${encodeURIComponent(`
const routes = JSON.parse(process.env.MOCK_ROUTES || '{}');
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = init.method || 'GET';
  const key = method + ' ' + u.pathname.replace(/^\\/repos\\/o\\/r/, '');
  console.log('CALL ' + JSON.stringify({ key, body: init.body ? JSON.parse(init.body) : null }));
  const body = key in routes ? routes[key] : method === 'GET' ? [] : {};
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
};
`)}`;

type Call = { key: string; body: { labels?: string[]; body?: string } | null };
function apply(mode: 'split' | 'check', answer: object, open: boolean): { calls: Call[]; stdout: string } {
  const file = join(dir, `answer-${++ids}.json`);
  writeFileSync(file, JSON.stringify(answer));
  const routes = { 'GET /issues/400': { number: 400, id: 1, labels: [{ name: 'change-request' }], state: open ? 'open' : 'closed' } };
  const r = spawnSync(process.execPath, ['--import', FAKE_FETCH, '.github/agents/coordinator-apply.ts'], {
    env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't', RUN_URL: 'https://run', MOCK_ROUTES: JSON.stringify(routes), TICKET: '400', MODE: mode, RESULT: 'success', OUTPUT_FILE: file, SUMMARY: summary() },
    encoding: 'utf8',
  });
  expect(r.status, r.stderr).toBe(0);
  const calls = r.stdout.split('\n').filter((l) => l.startsWith('CALL ')).map((l) => JSON.parse(l.slice(5)) as Call);
  return { calls, stdout: r.stdout };
}
const labelled = (calls: Call[], label: string) => calls.some((c) => c.key === 'POST /issues/400/labels' && c.body?.labels?.includes(label));
const commented = (calls: Call[]) => calls.filter((c) => c.key === 'POST /issues/400/comments').map((c) => c.body!.body!).join('\n');

test('the run summary marks the refused Preview command blocked, whatever the mode', () => {
  expect(decode(summary())?.blocked?.map((b) => b.step)).toEqual(['Look at the Preview']);
});

test('mode split: a refused Preview command does not stop the run; its answer is applied', () => {
  const ask = { action: 'ask', summary: 'Which page do you mean?', tickets: [], audience: 'project-manager' };
  const { calls, stdout } = apply('split', ask, true);
  expect(labelled(calls, 'needs-human')).toBe(false);
  expect(labelled(calls, 'needs-info')).toBe(true);
  expect(commented(calls)).not.toContain('<!-- coordinator: stopped -->');
  expect(commented(calls)).toContain('Which page do you mean?');
  expect(stdout).toContain("mode split has no Required steps");
});

test('mode check: the same refusal still stops it with needs-human, never a match', () => {
  const { calls } = apply('check', { action: 'match', summary: 'Looks right.', tickets: [] }, false);
  expect(labelled(calls, 'needs-human')).toBe(true);
  const text = commented(calls);
  expect(text).toContain('<!-- coordinator: stopped -->');
  expect(text).toContain('Look at the Preview');
  expect(text).not.toContain('<!-- coordinator: match -->');
});
