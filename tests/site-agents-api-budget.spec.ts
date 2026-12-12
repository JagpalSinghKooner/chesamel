import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { API_WARN, apiText, readBudget, resetTime } from '../.github/actions/api-budget/budget.mjs';
import { MARKER, body, nextBody, pickIssue, sections, sectionsOf, warnsApi, type Budget, type OpsBudget, type StatusInput } from '../.github/agents/status-rules.ts';

// #433 (part of #432): chesamel-bot's API allowance in every App-token job's
// run summary and on the status issue.

const RESET = Date.parse('2026-12-05T21:45:41Z') / 1000;
const budget = (remaining: number): Budget => ({ limit: 5000, remaining, reset: RESET });
const input = (api: Budget | null | undefined, opsApi?: OpsBudget): StatusInput => ({
  now: '2026-12-05T21:30:00Z',
  ...(api === undefined ? {} : { api }),
  ...(opsApi === undefined ? {} : { opsApi }),
  waiting: [],
  inFlight: [],
  ready: [],
  merged: [],
  failedRuns: [],
  consolidation: null,
});

test('API line: count, limit and the reset in UTC', () => {
  expect(apiText(budget(4321))).toBe('API: 4,321 of 5,000 left, resets 21:45 UTC');
  expect(resetTime(Date.parse('2026-12-06T03:05:00Z') / 1000)).toBe('03:05 UTC');
});

test('API line: a warning under 500 left, not at 500', () => {
  expect(API_WARN).toBe(500);
  expect(apiText(budget(500))).toBe('API: 500 of 5,000 left, resets 21:45 UTC');
  expect(apiText(budget(499))).toBe("⚠️ API: 499 of 5,000 left, resets 21:45 UTC. Under 500 left: chesamel-bot's calls may soon be refused (#432).");
  expect(apiText(budget(1))).toMatch(/^⚠️ API: 1 of 5,000 left.*may soon be refused/);
  expect(apiText(budget(0))).toBe("⚠️ API: 0 of 5,000 left, resets 21:45 UTC. Spent: chesamel-bot's calls are refused until the reset (#432).");
});

test('API line: a failed reading says so', () => {
  expect(apiText(null)).toBe('API: the allowance could not be read.');
});

test('status body: the API line sits beside "Last updated", above the compared sections', () => {
  const text = body(sections(input(budget(4321))), '2026-12-05T21:30:00Z', budget(4321));
  const [head, rest] = text.split(MARKER);
  expect(head).toContain('_Last updated 5 Dec, 21:30 UTC.');
  expect(head).toContain('API: 4,321 of 5,000 left, resets 21:45 UTC');
  expect(rest).not.toContain('API:');
  expect(sectionsOf(text)).toBe(sections(input(budget(4321))).trim());
});

test('status body: no API line when the input has none', () => {
  expect(body(sections(input(undefined)), '2026-12-05T21:30:00Z')).not.toContain('API:');
});

test('status edit: a new count alone makes no edit', () => {
  const old = body(sections(input(budget(4321))), '2026-12-05T20:00:00Z', budget(4321));
  expect(nextBody(old, input(budget(2100)))).toBeNull();
  expect(nextBody(old, input(budget(500)))).toBeNull();
});

test('status edit: dropping under 500 rewrites the body with the warning', () => {
  const old = body(sections(input(budget(4321))), '2026-12-05T20:00:00Z', budget(4321));
  const next = nextBody(old, input(budget(312)));
  expect(next).not.toBeNull();
  expect(warnsApi(next)).toBe(true);
  expect(next).toContain('⚠️ API: 312 of 5,000 left');
});

test('status edit: while warning, a new low count makes no edit; recovering rewrites without it', () => {
  const old = body(sections(input(budget(312))), '2026-12-05T20:00:00Z', budget(312));
  expect(warnsApi(old)).toBe(true);
  expect(nextBody(old, input(budget(40)))).toBeNull();
  const next = nextBody(old, input(budget(4990)));
  expect(next).not.toBeNull();
  expect(warnsApi(next)).toBe(false);
  expect(next).toContain('API: 4,990 of 5,000 left');
});

test('status edit: a failed reading or a body from before #433 forces no edit', () => {
  const ok = body(sections(input(budget(4321))), '2026-12-05T20:00:00Z', budget(4321));
  expect(nextBody(ok, input(null))).toBeNull();
  const before = body(sections(input(undefined)), '2026-12-05T20:00:00Z');
  expect(nextBody(before, input(budget(4321)))).toBeNull();
  // A warning while the old body had no line at all does edit.
  expect(warnsApi(nextBody(before, input(budget(12))))).toBe(true);
});

test('status edit: a changed section still rewrites, with the fresh API line', () => {
  const old = body(sections(input(budget(4321))), '2026-12-05T20:00:00Z', budget(4321));
  const changed = { ...input(budget(3000)), merged: [{ number: 9, title: 'Nine', mergedAt: '2026-12-05T21:00:00Z' }] };
  expect(nextBody(old, changed)).toContain('API: 3,000 of 5,000 left');
});

// #465: chesamel-ops beside chesamel-bot, one line each.

test('API line: the warning names the App', () => {
  expect(apiText(budget(499), 'chesamel-ops')).toBe("⚠️ API: 499 of 5,000 left, resets 21:45 UTC. Under 500 left: chesamel-ops's calls may soon be refused (#432).");
  expect(apiText(budget(0), 'chesamel-ops')).toMatch(/Spent: chesamel-ops's calls are refused/);
  expect(apiText(budget(4321), 'chesamel-ops')).toBe('API: 4,321 of 5,000 left, resets 21:45 UTC');
});

test('status body: both Apps, one line each, above the compared sections', () => {
  const text = body(sections(input(budget(4321), budget(4990))), '2026-12-05T21:30:00Z', budget(4321), budget(4990));
  const [head, rest] = text.split(MARKER);
  expect(head).toContain('chesamel-bot: API: 4,321 of 5,000 left, resets 21:45 UTC  \nchesamel-ops: API: 4,990 of 5,000 left, resets 21:45 UTC\n');
  expect(rest).not.toContain('API:');
});

test('status body: chesamel-ops not set up yet, or unread', () => {
  const missing = body('', '2026-12-05T21:30:00Z', budget(4321), 'missing');
  expect(missing).toContain("chesamel-ops: not set up yet: its jobs spend chesamel-bot's calls (#465).");
  expect(warnsApi(missing)).toBe(false);
  expect(body('', '2026-12-05T21:30:00Z', budget(4321), null)).toContain('chesamel-ops: API: the allowance could not be read.');
});

test('status edit: either App under 500 warns; a new count alone makes no edit', () => {
  const old = body(sections(input(budget(4321), budget(4990))), '2026-12-05T20:00:00Z', budget(4321), budget(4990));
  expect(nextBody(old, input(budget(2100), budget(3000)))).toBeNull();
  const opsLow = nextBody(old, input(budget(4321), budget(12)));
  expect(warnsApi(opsLow)).toBe(true);
  expect(opsLow).toContain("chesamel-ops: ⚠️ API: 12 of 5,000 left, resets 21:45 UTC. Under 500 left: chesamel-ops's calls may soon be refused (#432).");
  const botLow = nextBody(old, input(budget(40), budget(4990)));
  expect(botLow).toContain("chesamel-bot: ⚠️ API: 40 of 5,000 left");
  // While warning, a new low count makes no edit; both recovering does.
  expect(nextBody(opsLow, input(budget(4321), budget(5)))).toBeNull();
  expect(warnsApi(nextBody(opsLow, input(budget(4321), budget(4990))))).toBe(false);
  // chesamel-ops appearing changes nothing on its own.
  const before = body(sections(input(budget(4321), 'missing')), '2026-12-05T20:00:00Z', budget(4321), 'missing');
  expect(nextBody(before, input(budget(4321), budget(4990)))).toBeNull();
});

test('status issue: one chesamel-ops opened counts as well as chesamel-bot\'s', () => {
  expect(pickIssue([{ number: 9, author: 'chesamel-ops' }])?.number).toBe(9);
  expect(pickIssue([{ number: 9, author: 'chesamel-ops[bot]' }, { number: 3, author: 'chesamel-bot' }])?.number).toBe(3);
  expect(pickIssue([{ number: 9, author: 'someone' }])).toBeNull();
});

test('readBudget: reads the core allowance from GET /rate_limit with the token', async () => {
  let seen: { url: string; auth: string } | null = null;
  const fake = (async (url: string, init: { headers: Record<string, string> }) => {
    seen = { url, auth: init.headers.authorization };
    return new Response(JSON.stringify({ resources: { core: { limit: 5000, remaining: 30, reset: RESET, used: 4970 } } }), { status: 200 });
  }) as unknown as typeof fetch;
  expect(await readBudget('tok', fake)).toEqual({ limit: 5000, remaining: 30, reset: RESET });
  expect(seen).toEqual({ url: 'https://api.github.com/rate_limit', auth: 'Bearer tok' });
});

test('readBudget: a refused reading throws, for the caller to report', async () => {
  const fake = (async () => new Response('nope', { status: 401 })) as unknown as typeof fetch;
  await expect(readBudget('tok', fake)).rejects.toThrow('GET /rate_limit: 401');
});

// Every job that mints chesamel-bot's App token calls the action straight
// after minting and as its last step, by its full path pinned to a commit on
// main (#1173, tests/site-agents-pinned-actions.spec.ts checks the SHA),
// guarded so it runs even when an earlier step failed.

const ACTION = 'uses: JagpalSinghKooner/chesamel/.github/actions/api-budget@';
const files = readdirSync('.github/workflows').filter((f) => f.endsWith('.yml'));

function jobs(text: string): { name: string; steps: string[] }[] {
  const body = text.slice(text.indexOf('\njobs:\n'));
  return body
    .split(/\n(?=  [A-Za-z0-9_-]+:\s*\n)/)
    .slice(1)
    .map((job) => ({
      name: job.match(/^ {2}([A-Za-z0-9_-]+):/)![1],
      steps: job.split(/\n(?= {6}- )/).slice(1).map((s) => s.replace(/\n\s*(#[^\n]*)?$/g, '').trimEnd()),
    }));
}

const minting = files.flatMap((file) =>
  jobs(readFileSync(`.github/workflows/${file}`, 'utf8'))
    .filter((j) => j.steps.some((s) => s.includes('uses: actions/create-github-app-token@')))
    .map((j) => ({ file, ...j })),
);

test('API budget: all 52 App-token jobs are found', () => {
  expect(minting.map((j) => `${j.file}:${j.name}`).sort()).toEqual(
    [
      'consolidation.yml:alert',
      'consolidation.yml:answer',
      'consolidation.yml:apply',
      'consolidation.yml:work',
      'diary.yml:record',
      'dispatcher.yml:after-merge',
      'dispatcher.yml:canary-watch', // #1290
      'dispatcher.yml:health', // #1295
      'dispatcher.yml:slack', // #920
      'dispatcher.yml:slack-due', // #923
      'main-red.yml:main-red', // #792
      'main-pages.yml:pages', // #1089
      'pause.yml:freeze', // #1165
      'pause.yml:guard', // #1165
      'policy.yml:policy',
      'production-check.yml:green',
      'production-check.yml:live', // #953
      'production-check.yml:rollback',
      'production-hold.yml:comment',
      'review.yml:flaky',
      'review.yml:missing-preview', // #1226
      'review.yml:pages', // #1063
      'review.yml:review',
      'review.yml:verdict',
      // #1289: each canary's record posts its check.
      'review.yml:canary',
      'role-content-writer.yml:canary',
      'role-developer.yml:canary',
      'role-harness-developer.yml:canary',
      'role-seo-specialist.yml:canary',
      // #1291: the other model workflows' canaries.
      'consolidation.yml:canary',
      'role-coordinator.yml:canary',
      'role-designer.yml:canary',
      // #1161: a builder's work job, where its model runs, mints no token; its push job does.
      'role-content-writer.yml:mark-rebase',
      'role-content-writer.yml:push',
      'role-content-writer.yml:report',
      'role-coordinator.yml:apply',
      'role-coordinator.yml:slack-due', // #923
      'role-coordinator.yml:work',
      'role-designer.yml:apply',
      'role-designer.yml:work',
      'role-developer.yml:mark-rebase',
      'role-developer.yml:push',
      'role-developer.yml:report',
      'role-harness-developer.yml:mark-rebase',
      'role-harness-developer.yml:push',
      'role-harness-developer.yml:report',
      'role-seo-specialist.yml:mark-rebase',
      'role-seo-specialist.yml:push',
      'role-seo-specialist.yml:report',
      'status.yml:auto-merge-off',
      'status.yml:status',
      'usage-limit-wait.yml:failed',
    ].sort(),
  );
});

for (const job of minting) {
  test(`API budget: ${job.file} ${job.name} reads the allowance after minting and last`, () => {
    const at = job.steps.findIndex((s) => s.includes('uses: actions/create-github-app-token@'));
    expect(job.steps[at]).toMatch(/- id: token\n/);
    const start = job.steps[at + 1];
    const end = job.steps[job.steps.length - 1];
    for (const [step, when] of [
      [start, 'start'],
      [end, 'end'],
    ] as const) {
      expect(step).toContain(ACTION);
      expect(step).toContain("if: always() && steps.token.outputs.token != ''");
      expect(step).toContain('token: ${{ steps.token.outputs.token }}');
      // #465: the App that minted it, from the token step's output: no call.
      expect(step).toContain('app: ${{ steps.token.outputs.app-slug }}');
      expect(step).toContain(`when: ${when}`);
    }
    expect(job.steps.filter((s) => s.includes('/actions/api-budget@'))).toHaveLength(2);
  });
}
