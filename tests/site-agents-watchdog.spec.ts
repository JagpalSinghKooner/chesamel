// #1295 (ADR-0020, the #1235 grill's decision 8): a watchdog for a silent
// queue. The Slack relay Worker's own Cloudflare timer, every 30 minutes,
// sends `repository_dispatch` kind `health` with chesamel-slack's token; the
// dispatcher's `health` job (no model) finds a stall, pokes the fill once
// (kind `freed`), and if it is still a stall on the next check posts once in
// #web-pm. The rules (.github/agents/health-rules.ts) run here on fixtures,
// the Worker's timer with a fake fetch, and the workflow by its YAML.

import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { ticket } from '../.github/agents/fixtures';
import {
  BREAKER,
  FINISH_STALL_HOURS,
  HEALTH_KIND,
  START_STALL_MINUTES,
  findStalls,
  freedPayload,
  healthStep,
  isRoleRun,
  readState,
  stallText,
  type HealthFacts,
  type HealthRun,
  type HealthState,
} from '../.github/agents/health-rules';
import { payloadProblem } from '../.github/agents/engine';
import { senderProblem } from '../.github/agents/dispatch-sender';
import { JOBS, SLACK_LOGIN } from '../.github/agents/apps';
import { HEALTH_CRON, healthBody, scheduled, type Deps, type Env, type Kv } from '../worker/src/relay';
import { generateKeyPairSync } from 'node:crypto';

const NOW = new Date('2026-12-10T03:00:00Z');
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const WORKFLOWS = new Set(['role-developer.yml', 'role-harness-developer.yml', 'role-designer.yml', 'role-coordinator.yml']);

const run = (title: string, createdMinutesAgo: number, over: Partial<HealthRun> = {}): HealthRun => ({
  title,
  status: 'completed',
  createdAt: ago(createdMinutesAgo),
  updatedAt: ago(Math.max(0, createdMinutesAgo - 20)),
  ...over,
});

const facts = (over: Partial<HealthFacts> = {}): HealthFacts => ({
  holds: [],
  tickets: [],
  workflows: WORKFLOWS,
  runs: [],
  now: NOW,
  ...over,
});

const flying = (n: number, role = 'developer') => ticket(n, { labels: ['ready-for-agent', `role:${role}`, 'in-progress'] });

test.describe('what counts as a Role run (#1295)', () => {
  test("a builder's or the Designer's run on a ticket, and a Coordinator refresh, count; other Coordinator modes and other workflows don't", () => {
    for (const t of ['Developer: build #12', 'Harness Developer: fix #9', 'SEO Specialist: rebase #3', 'Content Writer: build #4', 'Designer: build #5', 'Coordinator: refresh #7']) expect(isRoleRun(t), t).toBe(true);
    for (const t of ['Coordinator: watch', 'Coordinator: split #7', 'Agent review: #12', 'Usage limit wait: role-developer.yml #12', 'Policy: #12']) expect(isRoleRun(t), t).toBe(false);
  });
});

test.describe('the two stall shapes (#1295)', () => {
  test('shape 1: a lane with a free slot and an unblocked ready ticket, and no Role run started for 30 minutes', () => {
    const found = findStalls(facts({ tickets: [ticket(10)], runs: [run('Developer: build #8', START_STALL_MINUTES + 5)] }));
    expect(found.stalls).toEqual([{ shape: 'start', lane: 'site', tickets: [10], since: ago(START_STALL_MINUTES + 5) }]);
  });

  test('shape 1 names the Harness lane for a Harness Developer ticket', () => {
    const found = findStalls(facts({ tickets: [ticket(11, { labels: ['ready-for-agent', 'role:harness-developer'] })], runs: [run('Developer: build #8', 45)] }));
    expect(found.stalls.map((s) => [s.shape, s.lane, s.tickets])).toEqual([['start', 'harness', [11]]]);
  });

  test('shape 1 is no stall when a Role run started within 30 minutes', () => {
    expect(findStalls(facts({ tickets: [ticket(10)], runs: [run('Developer: build #8', START_STALL_MINUTES - 1)] })).stalls).toEqual([]);
  });

  test('shape 1 is no stall when the ready ticket is blocked, its lane is full, or it is parked or waiting on the Project Manager', () => {
    const old = [run('Developer: build #8', 120)];
    expect(findStalls(facts({ tickets: [ticket(10, { openBlockers: [9] })], runs: old })).stalls).toEqual([]);
    expect(findStalls(facts({ tickets: [flying(1), flying(2), flying(3), ticket(10)], runs: [run('Developer: build #1', 60, { status: 'in_progress' })] })).stalls).toEqual([]);
    expect(findStalls(facts({ tickets: [ticket(10, { labels: ['ready-for-agent', 'role:developer', 'parked'] })], runs: old })).stalls).toEqual([]);
    expect(findStalls(facts({ tickets: [ticket(10, { labels: ['ready-for-agent', 'role:developer', 'needs-info'] })], runs: old })).stalls).toEqual([]);
  });

  test('shape 1 with no Role run on record at all is a stall since an unknown time', () => {
    expect(findStalls(facts({ tickets: [ticket(10)] })).stalls).toEqual([{ shape: 'start', lane: 'site', tickets: [10], since: null }]);
  });

  test('shape 2: a ticket in progress and no Role run finished for 3 hours', () => {
    const hours = FINISH_STALL_HOURS * 60;
    const found = findStalls(facts({ tickets: [flying(20)], runs: [run('Developer: build #20', hours + 30, { updatedAt: ago(hours + 10) })] }));
    expect(found.stalls).toEqual([{ shape: 'finish', lane: 'site', tickets: [20], since: ago(hours + 10) }]);
  });

  test('shape 2 is no stall when a Role run finished within 3 hours, or one is running now', () => {
    const hours = FINISH_STALL_HOURS * 60;
    expect(findStalls(facts({ tickets: [flying(20)], runs: [run('Developer: build #19', hours, { updatedAt: ago(hours - 5) })] })).stalls).toEqual([]);
    // A run still running (capped at 120 minutes) is work, not silence.
    const running = run('Developer: build #20', 30, { status: 'in_progress', updatedAt: ago(1) });
    expect(findStalls(facts({ tickets: [flying(20)], runs: [running, run('Developer: build #19', hours + 60, { updatedAt: ago(hours + 40) })] })).stalls).toEqual([]);
  });

  test('shape 2 counts only `in-progress`: an `awaiting-pm` ticket waits for the Project Manager, not the queue', () => {
    const awaiting = ticket(20, { labels: ['ready-for-agent', 'role:developer', 'awaiting-pm'] });
    expect(findStalls(facts({ tickets: [awaiting], runs: [run('Developer: build #20', 600, { updatedAt: ago(590) })] })).stalls).toEqual([]);
  });

  test("another workflow's runs never hide a stall: a Coordinator watch or a review isn't a Role run", () => {
    const found = findStalls(facts({ tickets: [ticket(10)], runs: [run('Coordinator: watch', 1, { status: 'in_progress' }), run('Agent review: #12', 2), run('Developer: build #8', 90)] }));
    expect(found.stalls.map((s) => s.shape)).toEqual(['start']);
  });

  test('both shapes at once, one per lane each', () => {
    const tickets = [flying(1, 'harness-developer'), ticket(10)];
    const found = findStalls(facts({ tickets, runs: [run('Harness Developer: build #1', 400, { updatedAt: ago(380) })] }));
    expect(found.stalls).toEqual([
      { shape: 'start', lane: 'site', tickets: [10], since: ago(400) },
      { shape: 'finish', lane: 'harness', tickets: [1], since: ago(380) },
    ]);
  });
});

test.describe('nothing is found while paused, held or waiting on a limit (#1295)', () => {
  const stalled = { tickets: [ticket(10), flying(20)], runs: [run('Developer: build #20', 600, { updatedAt: ago(590) })] };

  test('the fixture is a stall of both shapes when nothing holds it', () => {
    expect(findStalls(facts(stalled)).stalls.map((s) => s.shape)).toEqual(['start', 'finish']);
  });

  for (const label of ['paused', BREAKER, 'production-red']) {
    test(`an open ${label} issue: no stall`, () => {
      const found = findStalls(facts({ ...stalled, holds: [{ number: 99, labels: [label] }] }));
      expect(found.stalls).toEqual([]);
      expect(found.why).toContain('#99');
      expect(found.why).toContain(label);
    });
  }

  test('a usage or API limit wait still queued or sleeping: no stall', () => {
    for (const status of ['queued', 'in_progress', 'waiting']) {
      const found = findStalls(facts({ ...stalled, runs: [...stalled.runs, run('Usage limit wait: role-developer.yml #20', 60, { status })] }));
      expect(found.stalls, status).toEqual([]);
      expect(found.why).toMatch(/limit/);
    }
    // A finished wait holds nothing.
    expect(findStalls(facts({ ...stalled, runs: [...stalled.runs, run('Usage limit wait: role-developer.yml #20', 60)] })).stalls.length).toBe(2);
  });
});

test.describe('poke once, post once, then quiet until the stall ends and begins again (#1295)', () => {
  const stall = findStalls(facts({ tickets: [ticket(10)], runs: [run('Developer: build #8', 90)] })).stalls;
  const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

  test('first check pokes the fill, second posts once, third posts nothing', () => {
    const first = healthStep(null, stall, at(0));
    expect(first.action).toBe('poke');
    const second = healthStep(first.state, stall, at(30));
    expect(second.action).toBe('post');
    const third = healthStep(second.state, stall, at(60));
    expect(third.action).toBe('none');
    expect(healthStep(third.state, stall, at(90)).action).toBe('none');
  });

  test('the stall ending clears it, so a new stall pokes and posts again', () => {
    const posted = healthStep(healthStep(null, stall, at(0)).state, stall, at(30)).state;
    const ended = healthStep(posted, [], at(60));
    expect(ended.action).toBe('none');
    expect(ended.state).toBeNull();
    expect(healthStep(ended.state, stall, at(90)).action).toBe('poke');
  });

  test('a stall that ends after the poke posts nothing', () => {
    const poked = healthStep(null, stall, at(0)).state;
    expect(healthStep(poked, [], at(30))).toEqual({ action: 'none', state: null, why: expect.stringMatching(/ended/) });
  });

  test('the poke is kind freed, as chesamel-bot, which the dispatcher accepts from chesamel-bot', () => {
    const p = freedPayload(stall);
    expect(p.kind).toBe('freed');
    expect(p.ticket).toBeNull();
    expect(payloadProblem(p)).toBeNull();
    expect(senderProblem(p.kind, 'chesamel-bot[bot]')).toBeNull();
  });

  test('the stored state is read back, and a broken or missing one reads as none', () => {
    const state = healthStep(null, stall, at(0)).state as HealthState;
    expect(readState(JSON.stringify(state))).toEqual(state);
    for (const bad of ['', 'nope', '{}', '{"seen":1}', 'null']) expect(readState(bad), bad).toBeNull();
  });

  test('the #web-pm post names the lane and since when, and the poke that changed nothing', () => {
    const text = stallText([...stall, { shape: 'finish', lane: 'harness', tickets: [1], since: '2026-12-10T00:00:00Z' }], { pokedAt: at(0).toISOString(), runUrl: 'https://github.com/o/r/actions/runs/1' });
    expect(text).toContain('Site lane');
    expect(text).toContain('#10');
    expect(text).toContain(`since 10 Dec 01:30 UTC`);
    expect(text).toContain('Harness lane');
    expect(text).toContain('since 10 Dec 00:00 UTC');
    expect(text).toContain('https://github.com/o/r/actions/runs/1');
    expect(text).toMatch(/poked/i);
    const unknown = stallText([{ shape: 'start', lane: 'site', tickets: [10], since: null }], { pokedAt: at(0).toISOString(), runUrl: 'u' });
    expect(unknown).toContain('no Role run on record');
  });
});

test.describe("the Worker's timer (#1295)", () => {
  class FakeKv implements Kv {
    async get() {
      return null;
    }
    async put() {}
  }
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const env: Env = {
    SLACK_SIGNING_SECRET: 's',
    SLACK_BOT_TOKEN: 'xoxb-test',
    CHESAMEL_SLACK_APP_ID: '123',
    CHESAMEL_SLACK_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
    SLACK_EVENTS: new FakeKv(),
    GITHUB_REPOSITORY: 'JagpalSinghKooner/chesamel',
    ALERT_CHANNEL: 'C0CQ4R2MXMZ',
  };

  function world(dispatchStatus = 204) {
    const calls: { url: string; method: string; auth: string; body: any }[] = [];
    const logs: string[] = [];
    const deps: Deps = {
      now: () => 1_765_335_600,
      log: (l) => logs.push(l),
      fetch: async (url, init = {}) => {
        calls.push({ url, method: init.method ?? 'GET', auth: init.headers?.authorization ?? '', body: init.body ? JSON.parse(init.body) : null });
        if (url.endsWith('/repos/JagpalSinghKooner/chesamel/installation')) return Response.json({ id: 42 });
        if (url.endsWith('/app/installations/42/access_tokens')) return Response.json({ token: 'ghs_test' });
        if (url.endsWith('/dispatches')) return new Response(null, { status: dispatchStatus });
        return new Response('not found', { status: 404 });
      },
    };
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p) };
    return { calls, logs, deps, ctx, pending };
  }

  test("the timer sends repository_dispatch kind health with chesamel-slack's installation token, and nothing to Slack", async () => {
    const w = world();
    scheduled({ cron: HEALTH_CRON, scheduledTime: 0 }, env, w.ctx, w.deps);
    await Promise.all(w.pending);
    const dispatches = w.calls.filter((c) => c.url.endsWith('/dispatches'));
    expect(dispatches).toHaveLength(1);
    expect(dispatches[0].method).toBe('POST');
    expect(dispatches[0].url).toBe('https://api.github.com/repos/JagpalSinghKooner/chesamel/dispatches');
    expect(dispatches[0].auth).toBe('Bearer ghs_test');
    expect(dispatches[0].body).toEqual(healthBody());
    expect(dispatches[0].body).toEqual({ event_type: 'site-agents', client_payload: { kind: HEALTH_KIND, ticket: null, actor: SLACK_LOGIN, message: 'watchdog' } });
    expect(w.calls.some((c) => c.url.startsWith('https://slack.com/'))).toBe(false);
    expect(w.logs.join('\n')).toContain('health');
  });

  test('a GitHub error is logged, never thrown', async () => {
    const w = world(502);
    scheduled({ cron: HEALTH_CRON, scheduledTime: 0 }, env, w.ctx, w.deps);
    await Promise.all(w.pending);
    expect(w.logs.join('\n')).toMatch(/health.*failed.*502/);
  });

  test('wrangler.toml runs the timer every 30 minutes, and index.ts hands it to scheduled()', () => {
    expect(HEALTH_CRON).toBe('*/30 * * * *');
    const toml = readFileSync('worker/wrangler.toml', 'utf8');
    expect(toml).toMatch(/\[triggers\]\ncrons = \["\*\/30 \* \* \* \*"\]/);
    expect(readFileSync('worker/src/index.ts', 'utf8')).toMatch(/scheduled\(/);
  });
});

// ---------------------------------------------------------------- health.ts, on a fake GitHub and Slack

const FAKE_FETCH = `data:text/javascript,${encodeURIComponent(`
const routes = JSON.parse(process.env.MOCK_ROUTES || '{}');
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = init.method || 'GET';
  const path = u.hostname === 'slack.com' ? u.pathname : u.pathname.replace(/^\\/repos\\/o\\/r/, '');
  const key = method + ' ' + path;
  console.log('CALL ' + JSON.stringify({ key, body: init.body ? JSON.parse(init.body) : null }));
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (key in routes) return json(routes[key]);
  if (method === 'POST' && path === '/dispatches') return new Response(null, { status: 204 });
  if (path.startsWith('/actions/workflows/')) return json({ workflow_runs: [] });
  return json(method === 'GET' ? [] : {});
};
`)}`;

test.describe('health.ts on a fake GitHub (#1295)', () => {
  let dir = '';
  test.beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'site-agents-1295-'));
  });
  test.afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  const routes = {
    'GET /issues': [{ number: 10, title: 'Ready', state: 'open', user: { login: 'JagpalSinghKooner' }, labels: [{ name: 'ready-for-agent' }, { name: 'role:developer' }], body: '' }],
    'GET /actions/workflows': { workflows: [{ path: '.github/workflows/role-developer.yml', state: 'active' }] },
    'POST /api/chat.postMessage': { ok: true, ts: '1.1' },
  };

  function check(n: number) {
    const output = join(dir, `output-${n}`);
    writeFileSync(output, '');
    const r = spawnSync(process.execPath, ['--import', FAKE_FETCH, '.github/agents/health.ts'], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't', JOB_TOKEN: 't', SLACK_BOT_TOKEN: 'xoxb', GITHUB_RUN_ID: '7', GITHUB_OUTPUT: output, HEALTH_STATE_DIR: join(dir, 'state'), MOCK_ROUTES: JSON.stringify(routes) },
      encoding: 'utf8',
    });
    expect(r.status, r.stderr).toBe(0);
    const calls = r.stdout.split('\n').filter((l) => l.startsWith('CALL ')).map((l) => JSON.parse(l.slice(5)) as { key: string; body: any });
    return { writes: calls.filter((c) => !c.key.startsWith('GET ')), output: readFileSync(output, 'utf8') };
  }

  test('a ready ticket and no Role run: the first check pokes the fill, the second posts in #web-pm, the third does nothing', () => {
    const first = check(1);
    expect(first.writes.map((w) => w.key)).toEqual(['POST /dispatches']);
    expect(first.writes[0].body).toMatchObject({ event_type: 'site-agents', client_payload: { kind: 'freed', ticket: null, actor: 'chesamel-bot[bot]' } });
    expect(first.output).toContain('save=true');

    const second = check(2);
    expect(second.writes.map((w) => w.key)).toEqual(['POST /api/chat.postMessage']);
    expect(second.writes[0].body.channel).toBe('C0CQ4R2MXMZ');
    expect(second.writes[0].body.text).toContain('Site lane');
    expect(second.writes[0].body.text).toContain('#10');
    expect(second.output).toContain('save=true');

    const third = check(3);
    expect(third.writes).toEqual([]);
    expect(third.output).not.toContain('save=true');
  });
});

test.describe("dispatcher.yml's health job (#1295)", () => {
  const wf = parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8'));
  const job = wf.jobs.health;
  const ifOf = (name: string) => String(wf.jobs[name].if).replace(/\s+/g, ' ');

  test('runs only on kind health sent by chesamel-slack, and the other jobs never run on it', () => {
    expect(ifOf('health')).toContain(`github.event.client_payload.kind == '${HEALTH_KIND}'`);
    expect(ifOf('health')).toContain("github.event.sender.login == 'chesamel-slack[bot]'");
    for (const name of ['after-merge', 'event', 'fill', 'slack']) expect(ifOf(name), name).not.toContain("'health'");
    // The slack job needs kind slack; the rest refuse chesamel-slack altogether.
    expect(ifOf('slack')).toContain("github.event.client_payload.kind == 'slack'");
    for (const name of ['after-merge', 'event', 'fill']) expect(ifOf(name), name).toContain("github.event.sender.login != 'chesamel-slack[bot]'");
    expect(ifOf('slack-due')).not.toContain('chesamel-slack');
  });

  test('runs no model, reads with its own token, and writes only the poke (chesamel-bot) and the #web-pm post', () => {
    const text = JSON.stringify(job);
    expect(text).not.toMatch(/claude-code-action|ANTHROPIC|CLAUDE_CODE_OAUTH/);
    expect(job.environment).toBe('agents');
    expect(job.permissions).toEqual({ actions: 'read', issues: 'read' });
    expect(JOBS['dispatcher.yml:health']).toBe('bot');
    const mint = job.steps.find((s: { id?: string }) => s.id === 'token');
    expect(mint.with['permission-contents']).toBe('write');
    expect(mint.with['permission-issues']).toBe('read');
    expect(Object.keys(mint.with).filter((k) => k.startsWith('permission-')).sort()).toEqual(['permission-contents', 'permission-issues']);
    const script = job.steps.find((s: { run?: string }) => s.run?.includes('health.ts'));
    expect(script.run).toBe('node .github/agents/health.ts');
    expect(script.env).toEqual({
      GITHUB_TOKEN: '${{ steps.token.outputs.token }}',
      JOB_TOKEN: '${{ github.token }}',
      SLACK_BOT_TOKEN: '${{ secrets.SLACK_BOT_TOKEN }}',
      HEALTH_STATE_DIR: '.health',
    });
  });

  test('one check at a time, its state kept in the Actions cache, and never a cron: line in a workflow', () => {
    expect(job.concurrency).toEqual({ group: 'health', 'cancel-in-progress': false });
    const restore = job.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/cache/restore'));
    expect(restore.with.path).toBe('.health');
    expect(restore.with['restore-keys']).toBe('health-');
    const save = job.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/cache/save'));
    expect(save.with.path).toBe('.health');
    expect(save.if).toContain("steps.health.outputs.save == 'true'");
    expect(readFileSync('.github/workflows/dispatcher.yml', 'utf8')).not.toMatch(/^\s*-?\s*cron:/m);
    expect(wf.on).toEqual({ repository_dispatch: { types: ['site-agents'] } });
  });

  test('kind health is never a dispatcher kind the other jobs act on, and chesamel-slack is no sender for them', () => {
    expect(payloadProblem({ kind: HEALTH_KIND as never, ticket: null, actor: 'chesamel-bot[bot]', message: '' })).toMatch(/unknown kind/);
    expect(senderProblem('freed', SLACK_LOGIN)).toMatch(/isn't/);
  });
});
