import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import {
  AWAITING_PM,
  POLICY_APPROVAL_ONLY_MARKER,
  fixRoundTakesSlot,
  notFrontier,
  plan,
  pullEnded,
  readNeededBlockers,
  roleWorkflow,
  waitsOnlyForPm,
  wakesFillAfterReview,
  type HeadCheck,
  type Ticket,
} from '../.github/agents/engine.ts';
import { APPROVAL_ONLY_MARKER, report } from '../.github/policy/policy.ts';
import { circleSkip, duplicateSkip, stallVerdict, type IssueFacts } from '../.github/agents/watch-rules.ts';
import { latePlan } from '../.github/agents/slack-split.ts';
import { cancelPlan } from '../.github/agents/slack-summary.ts';
import { blocked, frontier, knownSince, needsYou, sinceKey, type Waiting } from '../.github/agents/status-rules.ts';

// #1225: a pull request waiting only for the Project Manager's approval kept
// its ticket's lane slot until it merged, so one such pull request stalled its
// whole lane (overnight on 9 to 10 Dec 2026 only one pull request merged).
// Settled: once `Build and test`, `URL parity on Preview`, `Cloudflare Pages`
// and `Agent review` are green on its head and its `Policy check` fails
// approval-only waiting for the Project Manager (their list), `in-progress`
// comes off and `awaiting-pm` goes on, and the fill starts the next ticket.

const BOT = 'chesamel-bot[bot]';
const ALL = new Set(['role-developer.yml', 'role-harness-developer.yml', 'role-designer.yml']);
const t = (number: number, labels: string[], over: Partial<Ticket> = {}): Ticket => ({ number, open: true, author: BOT, labels: ['ready-for-agent', ...labels], openBlockers: [], ...over });
// The Harness lane has 3 slots (#1250): two more in-progress Harness tickets fill
// the rest, so ticket 1's slot is the only one a frontier ticket could take.
const HARNESS_BUSY = [3, 4].map((n) => t(n, ['role:harness-developer', 'in-progress']));

// ---------------------------------------------------------------------------
// The head's checks: when a pull request waits only for the Project Manager.

let id = 0;
const run = (name: string, conclusion: string | null, o: { status?: string; app?: string; summary?: string } = {}): HeadCheck => ({
  id: ++id,
  name,
  status: o.status ?? (conclusion ? 'completed' : 'in_progress'),
  conclusion,
  app: { slug: o.app ?? (name === 'Agent review' || name === 'Policy check' ? 'chesamel-bot' : 'github-actions') },
  output: { summary: o.summary ?? '' },
});
const pmWait = report({
  conclusion: 'failure',
  failures: [{ rule: 'risky-path', message: "Touches a path on the Project Manager's list", files: ['.github/workflows/x.yml (gate)'] }],
  riskyFiles: ['.github/workflows/x.yml'],
  outOfScope: [],
  approved: false,
  reviewCleared: false,
  approvalOnly: true,
} as Parameters<typeof report>[0]).summary;
const reviewWait = report({
  conclusion: 'failure',
  failures: [{ rule: 'awaits-review', message: 'waits for a green Agent review', files: ['docs/agents/x.md'] }],
  riskyFiles: ['docs/agents/x.md'],
  outOfScope: [],
  approved: false,
  reviewCleared: false,
  approvalOnly: true,
} as Parameters<typeof report>[0]).summary;
const green = () => [run('Build and test', 'success'), run('URL parity on Preview', 'success'), run('Cloudflare Pages', 'success'), run('Agent review', 'success')];

test.describe('waitsOnlyForPm: the head waits only for the Project Manager', () => {
  test("the engine's copy of the approval-only marker is the Policy check's", () => {
    expect(POLICY_APPROVAL_ONLY_MARKER).toBe(APPROVAL_ONLY_MARKER);
  });

  test('four green checks and a Policy check waiting approval-only for their list: yes', () => {
    expect(waitsOnlyForPm([...green(), run('Policy check', 'failure', { summary: pmWait })])).toBe(true);
  });

  test('a Policy check waiting only for a green Agent review: no (it clears by itself)', () => {
    expect(waitsOnlyForPm([...green(), run('Policy check', 'failure', { summary: reviewWait })])).toBe(false);
  });

  test('a Policy check that is red for a reason an approval does not clear: no', () => {
    expect(waitsOnlyForPm([...green(), run('Policy check', 'failure', { summary: '**ai-attribution:** carries AI attribution\n**risky-path:** x' })])).toBe(false);
  });

  test('a passing Policy check: no (it merges)', () => {
    expect(waitsOnlyForPm([...green(), run('Policy check', 'success')])).toBe(false);
  });

  for (const name of ['Build and test', 'URL parity on Preview', 'Cloudflare Pages', 'Agent review']) {
    test(`${name} not green: no`, () => {
      const runs = green().map((r) => (r.name === name ? { ...r, conclusion: 'failure' } : r));
      expect(waitsOnlyForPm([...runs, run('Policy check', 'failure', { summary: pmWait })])).toBe(false);
      expect(waitsOnlyForPm([...green().filter((r) => r.name !== name), run('Policy check', 'failure', { summary: pmWait })])).toBe(false);
    });
  }

  test('a newer red attempt of a check counts over an older green one', () => {
    expect(waitsOnlyForPm([...green(), run('Build and test', 'failure'), run('Policy check', 'failure', { summary: pmWait })])).toBe(false);
  });

  test("an Agent review or Policy check not posted by chesamel-bot doesn't count", () => {
    const runs = green().map((r) => (r.name === 'Agent review' ? { ...r, app: { slug: 'someone' } } : r));
    expect(waitsOnlyForPm([...runs, run('Policy check', 'failure', { summary: pmWait })])).toBe(false);
    expect(waitsOnlyForPm([...green(), run('Policy check', 'failure', { summary: pmWait, app: 'github-actions' })])).toBe(false);
  });

  test("the verdict's own Policy re-run still going: the newest finished Policy check decides", () => {
    expect(waitsOnlyForPm([...green(), run('Policy check', 'failure', { summary: pmWait }), run('Policy check', null)])).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// plan(): the slot comes free, the next ticket starts, and `awaiting-pm` never starts.

test.describe('plan() and awaiting-pm', () => {
  test('decision 1: a Harness ticket whose pull request waits for the Project Manager frees the Harness slot, and the next starts', () => {
    const tickets = [t(1, ['role:harness-developer', 'in-progress'], { pull: 'awaits-pm' }), t(2, ['role:harness-developer']), ...HARNESS_BUSY];
    const p = plan(tickets, ALL);
    expect(p.release).toEqual([1]);
    expect(p.start).toEqual([{ ticket: 2, role: 'harness-developer' }]);
    expect(p.inFlight).toEqual([3, 4]);
  });

  test('decision 1: three Site tickets waiting for the Project Manager free all three Site slots', () => {
    const tickets = [1, 2, 3].map((n) => t(n, ['role:developer', 'in-progress'], { pull: 'awaits-pm' }));
    const p = plan([...tickets, t(4, ['role:developer']), t(5, ['role:content-writer']), t(6, ['role:designer'])], new Set([...ALL, 'role-content-writer.yml']));
    expect(p.release).toEqual([1, 2, 3]);
    expect(p.start.map((s) => s.ticket)).toEqual([4, 5, 6]);
  });

  test('a pull request still waiting on review or checks keeps its slot', () => {
    const p = plan([t(1, ['role:harness-developer', 'in-progress'], { pull: 'open' }), t(2, ['role:harness-developer']), ...HARNESS_BUSY], ALL);
    expect(p.release).toBeUndefined();
    expect(p.start).toEqual([]);
    expect(p.inFlight).toEqual([1, 3, 4]);
  });

  test('decision 2: an awaiting-pm ticket is never started again and takes no slot', () => {
    const waiting = t(1, ['role:harness-developer', AWAITING_PM], { pull: 'open' });
    expect(notFrontier(waiting)).toContain(AWAITING_PM);
    const p = plan([waiting, t(2, ['role:harness-developer'])], ALL);
    expect(p.start).toEqual([{ ticket: 2, role: 'harness-developer' }]);
    // Not read at all (no `pull`): still never started.
    expect(plan([t(1, ['role:harness-developer', AWAITING_PM])], ALL).start).toEqual([]);
  });

  test('decision 4: its pull request closed unmerged, `awaiting-pm` comes off and the ticket is an ordinary ready ticket again', () => {
    const p = plan([t(1, ['role:harness-developer', AWAITING_PM], { pull: 'none' })], ALL);
    expect(p.unawait).toEqual([1]);
    expect(p.start).toEqual([{ ticket: 1, role: 'harness-developer' }]);
  });

  test('decision 4: pullEnded tells a merged pull request from one closed unmerged', () => {
    const p = (merged: boolean, body: string, ref = 'other', label = 'agent-pr') => ({ merged_at: merged ? '2026-12-10T00:00:00Z' : null, body, head: { ref }, labels: [{ name: label }] });
    expect(pullEnded(1, [p(false, 'Ticket: #1')])).toBe('unmerged');
    expect(pullEnded(1, [p(true, 'Ticket: #1')])).toBe('merged');
    // An earlier one closed unmerged and a later one merged: merged wins, after-merge handles it.
    expect(pullEnded(1, [p(false, 'Ticket: #1'), p(true, '', '1-x')])).toBe('merged');
    // Another ticket's, or one not labelled agent-pr: not this ticket's.
    expect(pullEnded(1, [p(false, 'Ticket: #2'), p(false, 'Ticket: #1', 'x', 'other')])).toBe('unknown');
    expect(pullEnded(1, [])).toBe('unknown');
  });

  test('readNeededBlockers reads the blockers of a ticket whose awaiting-pm comes off, so a blocked one never starts', async () => {
    const tickets = [t(1, ['role:harness-developer', AWAITING_PM], { pull: 'none' })];
    const reads: number[] = [];
    await readNeededBlockers(tickets, ALL, null, async (n) => {
      reads.push(n);
      return [99];
    });
    expect(reads).toEqual([1]);
    expect(plan(tickets, ALL).start).toEqual([]);
  });

  test("readNeededBlockers counts a released slot as free, as plan() does", async () => {
    const tickets = [t(1, ['role:harness-developer', 'in-progress'], { pull: 'awaits-pm' }), t(2, ['role:harness-developer']), ...HARNESS_BUSY];
    const reads: number[] = [];
    await readNeededBlockers(tickets, ALL, null, async (n) => {
      reads.push(n);
      return [];
    });
    expect(reads).toEqual([2]);
  });

  test('decision 3: a fix round on an awaiting-pm ticket takes no slot', () => {
    expect(fixRoundTakesSlot(['role:developer'])).toBe(true);
    expect(fixRoundTakesSlot(['role:developer', AWAITING_PM])).toBe(false);
  });

  test('the verdict wakes the fill after a green review of an agent pull request whose ticket holds a slot', () => {
    expect(wakesFillAfterReview({ conclusion: 'success', agentPr: true, ticket: 5, labels: ['in-progress'] })).toBe(true);
    expect(wakesFillAfterReview({ conclusion: 'failure', agentPr: true, ticket: 5, labels: ['in-progress'] })).toBe(false);
    expect(wakesFillAfterReview({ conclusion: 'success', agentPr: false, ticket: 5, labels: ['in-progress'] })).toBe(false);
    expect(wakesFillAfterReview({ conclusion: 'success', agentPr: true, ticket: null, labels: ['in-progress'] })).toBe(false);
    expect(wakesFillAfterReview({ conclusion: 'success', agentPr: true, ticket: 5, labels: [AWAITING_PM] })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The fill, run against a stand-in GitHub.

interface Route {
  method?: string;
  match: string;
  status?: number;
  body?: unknown;
}

function runScript(script: string, env: Record<string, string>, routes: Route[], payload?: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'awaiting-pm-'));
  try {
    const log = join(dir, 'calls.log');
    const summary = join(dir, 'summary.md');
    const event = join(dir, 'event.json');
    writeFileSync(log, '');
    writeFileSync(summary, '');
    writeFileSync(event, JSON.stringify(payload ?? {}));
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method ?? 'GET';
  const path = url.pathname.replace('/repos/owner/repo', '') + url.search;
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, path, body: init.body ?? null }) + '\\n');
  const r = routes.find((r) => (r.method ?? 'GET') === method && path.startsWith(r.match)) ?? { body: method === 'GET' ? [] : {} };
  return new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve(script)], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', GITHUB_EVENT_PATH: event, GITHUB_STEP_SUMMARY: summary, ...env },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { method: string; path: string; body: string | null });
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const issue = (number: number, labels: string[], o: { body?: string; pull?: boolean } = {}) => ({
  number,
  title: `T${number}`,
  state: 'open',
  user: { login: BOT },
  body: o.body ?? '',
  labels: labels.map((name) => ({ name })),
  ...(o.pull ? { pull_request: {} } : {}),
});
const WORKFLOWS = ['developer', 'harness-developer', 'coordinator'].map((r) => ({ path: `.github/workflows/${roleWorkflow(r)}`, state: 'active' }));
const SHA = 'b'.repeat(40);
// The Harness lane's other two slots, taken (#1250), as HARNESS_BUSY above.
const HARNESS_BUSY_ISSUES = [3, 4].map((n) => issue(n, ['role:harness-developer', 'in-progress', 'ready-for-agent']));

function fill(open: unknown[], extra: Route[] = []) {
  return runScript(
    '.github/agents/dispatch.ts',
    { STEP: 'fill' },
    [
      ...extra,
      { match: '/actions/workflows?', body: { workflows: WORKFLOWS } },
      { match: '/issues?state=all&labels=production-red', body: [] },
      { match: '/issues?state=open&labels=paused', body: [] },
      { match: '/issues?state=open&per_page=100&page=1', body: open },
      { match: `/pulls/88`, body: { number: 88, head: { sha: SHA, ref: '1-x' }, body: 'Ticket: #1' } },
      { match: `/commits/${SHA}/check-runs`, body: { check_runs: [...green(), run('Policy check', 'failure', { summary: pmWait })] } },
      { method: 'DELETE', match: '/issues/', status: 204 },
      { match: '/issues/1/parent', status: 404, body: { message: 'Not Found' } },
      { match: '/issues/2/parent', status: 404, body: { message: 'Not Found' } },
    ],
    { client_payload: { kind: 'freed', ticket: 1, actor: BOT, message: 'x' }, sender: { login: 'github-actions[bot]' } },
  );
}

test.describe('the fill (dispatch.ts) releases the slot', () => {
  test('the in-progress ticket gets awaiting-pm, loses in-progress, and the next Harness ticket starts', () => {
    const r = fill([issue(1, ['role:harness-developer', 'in-progress', 'ready-for-agent']), issue(2, ['role:harness-developer', 'ready-for-agent']), ...HARNESS_BUSY_ISSUES, issue(88, ['agent-pr'], { body: 'Ticket: #1\n\nx', pull: true })]);
    expect(r.status, r.out).toBe(0);
    const writes = r.calls.filter((c) => c.method !== 'GET');
    expect(writes).toContainEqual({ method: 'POST', path: '/issues/1/labels', body: JSON.stringify({ labels: [AWAITING_PM] }) });
    expect(writes.some((c) => c.method === 'DELETE' && c.path === '/issues/1/labels/in-progress')).toBe(true);
    // The label goes on before in-progress comes off, so the ticket is never unlabelled in between.
    expect(writes.findIndex((c) => c.path === '/issues/1/labels' && c.method === 'POST')).toBeLessThan(writes.findIndex((c) => c.path === '/issues/1/labels/in-progress'));
    expect(writes).toContainEqual({ method: 'POST', path: '/issues/2/labels', body: JSON.stringify({ labels: ['in-progress'] }) });
    expect(writes.some((c) => c.path === '/actions/workflows/role-harness-developer.yml/dispatches' && (c.body ?? '').includes('"ticket":"2"'))).toBe(true);
  });

  test('a pull request still waiting on its checks keeps the slot', () => {
    const r = fill(
      [issue(1, ['role:harness-developer', 'in-progress', 'ready-for-agent']), issue(2, ['role:harness-developer', 'ready-for-agent']), ...HARNESS_BUSY_ISSUES, issue(88, ['agent-pr'], { body: 'Ticket: #1', pull: true })],
      [{ match: `/commits/${SHA}/check-runs`, body: { check_runs: [...green().slice(0, 3), run('Agent review', null), run('Policy check', 'failure', { summary: pmWait })] } }],
    );
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  test('an awaiting-pm ticket whose pull request is gone loses the label and starts again', () => {
    const unmerged = { number: 88, merged_at: null, body: 'Ticket: #1', head: { ref: '1-x' }, labels: [{ name: 'agent-pr' }] };
    const r = fill([issue(1, ['role:harness-developer', AWAITING_PM, 'ready-for-agent'])], [
      { match: '/pulls?state=open', body: [] },
      { match: '/pulls?state=closed', body: [unmerged] },
    ]);
    expect(r.status, r.out).toBe(0);
    const writes = r.calls.filter((c) => c.method !== 'GET');
    expect(writes.some((c) => c.method === 'DELETE' && c.path === `/issues/1/labels/${AWAITING_PM}`)).toBe(true);
    expect(writes.some((c) => c.path === '/actions/workflows/role-harness-developer.yml/dispatches' && (c.body ?? '').includes('"ticket":"1"'))).toBe(true);
    // It looked for the pull request by its branch too before deciding it was gone.
    expect(r.calls.some((c) => c.path.startsWith('/pulls?state=open'))).toBe(true);
  });

  test('an awaiting-pm ticket whose pull request has merged, but which is still open, is neither unawaited nor started', () => {
    // The merge's after-merge job hasn't run yet (it isn't in the fill's concurrency group): it closes the ticket.
    const merged = { number: 88, merged_at: '2026-12-10T12:00:00Z', body: 'Ticket: #1', head: { ref: '1-x' }, labels: [{ name: 'agent-pr' }] };
    const r = fill([issue(1, ['role:harness-developer', AWAITING_PM, 'ready-for-agent'])], [
      { match: '/pulls?state=open', body: [] },
      { match: '/pulls?state=closed', body: [merged] },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => c.method !== 'GET')).toEqual([]);
    expect(r.out).toContain('merged');
  });

  test('an awaiting-pm ticket with no pull request found at all, open or closed, is left as it is', () => {
    const r = fill([issue(1, ['role:harness-developer', AWAITING_PM, 'ready-for-agent'])], [
      { match: '/pulls?state=open', body: [] },
      { match: '/pulls?state=closed', body: [] },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  test('an awaiting-pm ticket whose pull request is open reads no checks and stays', () => {
    const r = fill([issue(1, ['role:harness-developer', AWAITING_PM, 'ready-for-agent']), issue(88, ['agent-pr'], { body: 'Ticket: #1', pull: true })]);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => c.method !== 'GET')).toEqual([]);
    expect(r.calls.some((c) => c.path.includes('/check-runs'))).toBe(false);
  });

  test("dispatcher.yml's fill job may read pull requests and checks", () => {
    const job = parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8')).jobs.fill;
    expect(job.permissions.checks).toBe('read');
    expect(job.permissions['pull-requests']).toBe('read');
  });
});

// ---------------------------------------------------------------------------
// Decision 3: a restart's fix round; decision 4: after the merge; the verdict's wake.

test.describe('the scripts around it', () => {
  test("decision 3: the Project Manager's restart of an awaiting-pm ticket starts its fix round without in-progress", () => {
    const PM = 'JagpalSinghKooner';
    const r = runScript(
      '.github/agents/dispatch.ts',
      { STEP: 'event' },
      [
        { match: '/actions/workflows?', body: { workflows: WORKFLOWS } },
        { match: '/issues?state=open&labels=paused', body: [] },
        { match: '/issues/comments/1', body: { user: { login: PM }, issue_url: 'https://api.github.com/repos/owner/repo/issues/85', created_at: '2026-12-10T10:00:00Z' } },
        { match: '/issues/85/events', body: [{ event: 'labeled', label: { name: 'needs-human' }, actor: { login: BOT }, created_at: '2026-12-10T09:00:00Z' }] },
        { match: '/issues/85/sub_issues', body: [] },
        { match: '/issues?state=open&labels=agent-pr', body: [issue(208, ['agent-pr', 'needs-human'], { body: 'Ticket: #85', pull: true })] },
        { match: '/issues/85', body: issue(85, ['role:harness-developer', AWAITING_PM, 'needs-human', 'ready-for-agent']) },
        { match: '/pulls/208', body: { number: 208, head: { ref: '85-x' }, body: 'Ticket: #85' } },
        { match: '/actions/workflows/role-harness-developer.yml/runs', body: { workflow_runs: [] } },
        { method: 'DELETE', match: '/issues/', status: 204 },
      ],
      { client_payload: { kind: 'restart', ticket: 85, actor: PM, message: 'https://github.com/owner/repo/issues/85#issuecomment-1' }, sender: { login: 'github-actions[bot]' } },
    );
    expect(r.status, r.out).toBe(0);
    const writes = r.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`);
    expect(writes).toEqual(['DELETE /issues/85/labels/needs-human', 'DELETE /issues/208/labels/needs-human', 'POST /actions/workflows/role-harness-developer.yml/dispatches']);
    expect(r.out).toContain(`taking no slot (${AWAITING_PM}, #1225)`);
  });

  test('decision 4: after the merge, awaiting-pm comes off the ticket', () => {
    const body = 'Ticket: #5\n\n## Follow-ups\n\nNone\n\n## Handoff\n\n**Landed:** it works.';
    const r = runScript('.github/agents/after-merge.ts', { PR_NUMBER: '77' }, [
      { match: '/pulls/77', body: { number: 77, html_url: 'https://pr/77', merged_at: '2026-12-10T00:00:00Z', body, head: { ref: '5-x' }, labels: [{ name: 'agent-pr' }] } },
      { match: '/issues/5/parent', status: 404, body: { message: 'Not Found' } },
      { match: '/issues/5/dependencies', body: [] },
      { match: '/issues/5/comments', body: [] },
      { match: '/issues/5', body: issue(5, ['role:harness-developer', AWAITING_PM]) },
      { method: 'DELETE', match: '/issues/', status: 204 },
      { method: 'POST', match: '/issues/5/comments', status: 201, body: {} },
      { method: 'PATCH', match: '/issues/5', body: {} },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.some((c) => c.method === 'DELETE' && c.path === `/issues/5/labels/${AWAITING_PM}`)).toBe(true);
  });

  test('decision 4: after a merge without a handoff, awaiting-pm comes off too', () => {
    const src = readFileSync('.github/agents/after-merge.ts', 'utf8');
    const early = src.slice(src.indexOf('if (!handoff)'), src.indexOf('const comment = handoffComment'));
    expect(early).toContain('removeLabel(ticket, AWAITING_PM)');
  });

  test("the verdict wakes the fill with kind freed after a green review", () => {
    const src = readFileSync('.github/agents/verdict.ts', 'utf8');
    expect(src).toContain('wakesFillAfterReview(');
    expect(src).toMatch(/kind: 'freed'[^\n]*#1225/);
  });
});

// ---------------------------------------------------------------------------
// Decision 5: the watch; decision 6: the status issue.

test('decision 5: the watch never counts an awaiting-pm ticket as a stall', () => {
  const facts = { number: 1, labels: ['in-progress', AWAITING_PM], limitWait: null, openPull: false, mergedPull: false, inProgressSince: '2026-12-01T00:00:00Z', lastRun: null };
  const v = stallVerdict(facts, new Date('2026-12-10T00:00:00Z'));
  expect(v.stalled).toBe(false);
  expect(v.stalled ? '' : v.why).toContain(AWAITING_PM);
});

// An `awaiting-pm` ticket no longer carries `in-progress`, but it has started:
// every rule that read `in-progress` as "started" reads `awaiting-pm` too.
test.describe('an awaiting-pm ticket still counts as started', () => {
  const facts = (number: number, labels: string[]): IssueFacts => ({ number, open: true, pull: false, author: BOT, labels, createdAt: '2026-12-09T00:00:00Z', pmComments: 0, botComments: [] });

  test('the watch never closes it as a duplicate', () => {
    expect(duplicateSkip({ close: 2, keep: 1, adds: 'Nothing' }, facts(2, ['role:developer', AWAITING_PM]), facts(1, ['role:developer']))).toContain(AWAITING_PM);
  });

  test('the watch never merges it into a circle', () => {
    const all = [facts(1, ['role:developer']), facts(2, ['role:developer', AWAITING_PM]), facts(3, ['role:developer'])];
    const skip = circleSkip({ area: 'home', keep: 1, merge: [{ ticket: 2, adds: 'x' }, { ticket: 3, adds: 'y' }], why: 'x' }, (n) => all.find((f) => f.number === n));
    expect(skip).toContain(AWAITING_PM);
  });

  test("a Slack request's late change adds to its work instead of rewriting it", () => {
    expect(latePlan([{ number: 2, open: true, labels: ['role:developer', AWAITING_PM] }])).toEqual({ do: 'add', blockers: [2], waiting: [] });
  });

  test("a Slack request's cancel leaves it to the Project Manager", () => {
    expect(cancelPlan([{ number: 2, open: true, labels: ['role:developer', AWAITING_PM] }])).toEqual({ close: [], toPM: [2] });
  });

  test("a stopped late split's half-opened ticket counts as going", () => {
    const src = readFileSync('.github/agents/coordinator-apply.ts', 'utf8');
    expect(src).toContain('[IN_PROGRESS, NEEDS_HUMAN, AWAITING_PM]');
  });
});

test.describe('decision 6: the status issue', () => {
  const w: Waiting = { number: 5, title: 'Free the slot', why: 'awaiting-pm', pull: 88, pr: false, since: '2026-12-10T06:00:00Z', labels: ['priority:high'] };

  test('Needs you lists an awaiting-pm ticket with its pull request', () => {
    const text = needsYou([w]);
    expect(text).toContain('Needs you (1)');
    expect(text).toContain('- #5 Free the slot (priority:high): its pull request #88 waits for your Approve in #web-pm (`awaiting-pm`), waiting since 10 Dec, 06:00 UTC');
  });

  test('the next run keeps its waiting since', () => {
    const old = `x\n<!-- status: sections -->\n${needsYou([w])}`;
    expect(knownSince(old, '2026-12-10T08:00:00Z').get(sinceKey(5, 'awaiting-pm'))).toBe('2026-12-10T06:00:00.000Z');
  });

  test('an awaiting-pm ticket is neither Next up nor Blocked', () => {
    const r = { ...t(5, ['role:developer', AWAITING_PM], { openBlockers: [9] }), title: 'x' };
    expect(frontier([r])).toEqual([]);
    expect(blocked([r])).toContain('Nothing is blocked');
  });

  test('status.ts reads awaiting-pm tickets for Needs you', () => {
    const src = readFileSync('.github/agents/status.ts', 'utf8');
    expect(src).toContain("why: 'awaiting-pm'");
  });
});

test('docs: handoff.md describes awaiting-pm', () => {
  const doc = readFileSync('docs/agents/handoff.md', 'utf8');
  expect(doc).toContain('`awaiting-pm`');
  expect(doc).toContain('#1225');
});
