import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import {
  CANARY_APP,
  CANARY_PREFIXES,
  CANARY_WAIT_MINUTES,
  MAX_CHECKED,
  breakerIssue,
  breakerMark,
  breakerOpenedFor,
  breakerText,
  canaryHold,
  canaryPayload,
  canaryState,
  commitsToRead,
  newestSystemMerge,
  passedPayload,
  readCanaryState,
  startsCanary,
  watchStep,
  type CanaryCheckRun,
  type MainCommit,
} from '../.github/agents/canary-hold';
import { canaryCheck } from '../.github/agents/canary-rules';
import { WATCHED } from '../.github/agents/security-events';
import { BOT, BREAKER, NEEDS_HUMAN, payloadProblem, plan, roleWorkflow, type Ticket } from '../.github/agents/engine';
import { BREAKER as HEALTH_BREAKER } from '../.github/agents/health-rules';
import { senderProblem } from '../.github/agents/dispatch-sender';
import { JOBS } from '../.github/agents/apps';
import { labelItem } from '../.github/agents/slack-pm';

// #1290 (ADR-0020 decisions 1, 2 and 4): after every merge that changes how
// agents run, the Developer's and the Reviewer's canaries (#1289) run before
// any real ticket starts, and a failure holds the queue: one `breaker` issue
// and one #web-pm message.

const M = 'a'.repeat(40);
const LATER = 'b'.repeat(40);
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
const commit = (sha: string, at: string, subject = 'Change how agents run (#1300)'): MainCommit => ({ sha, at, subject });
let nextId = 1;
const check = (role: string, conclusion: string, over: Partial<CanaryCheckRun> = {}): CanaryCheckRun => ({
  id: nextId++,
  name: canaryCheck(role),
  status: 'completed',
  conclusion,
  app: { slug: CANARY_APP },
  details_url: `https://github.com/o/r/actions/runs/${nextId}`,
  ...over,
});

test.describe('which merges start the canaries', () => {
  test("the list is security-events.ts's WATCHED plus scripts/, built from it, never a second copy", () => {
    expect(CANARY_PREFIXES).toEqual([...WATCHED.map((w) => w.prefix), 'scripts/']);
    expect(CANARY_PREFIXES).toEqual(['.github/workflows/', '.github/policy/', '.github/agents/', '.github/actions/', 'worker/', 'scripts/']);
    const source = readFileSync('.github/agents/canary-hold.ts', 'utf8');
    expect(source).toContain('WATCHED.map((w) => w.prefix)');
    expect(source).not.toContain("'.github/workflows/'");
  });

  test('a merge touching any listed path starts both canaries; one touching only src/** starts none', () => {
    for (const f of ['.github/workflows/role-developer.yml', '.github/policy/people.json', '.github/agents/engine.ts', '.github/actions/gh-api-limit/gh.sh', 'worker/src/relay.ts', 'scripts/keep-log.mjs'])
      expect(startsCanary(['src/pages/index.astro', f]), f).toBe(true);
    expect(startsCanary(['src/pages/index.astro', 'src/components/atoms/Button.astro'])).toBe(false);
    expect(startsCanary(['docs/agents/handoff.md', 'AGENTS.md', 'tests/site-agents-engine.spec.ts', 'public/_redirects'])).toBe(false);
    expect(startsCanary([])).toBe(false);
  });

  test("the payload is chesamel-bot's kind canary for the merge commit, Developer and Reviewer, which the dispatcher accepts", () => {
    const p = canaryPayload({ sha: M, pull: 1300 });
    expect(p).toMatchObject({ kind: 'canary', ticket: null, actor: BOT, canary: { sha: M, workflows: ['developer', 'reviewer'] } });
    expect(payloadProblem(p)).toBeNull();
    expect(senderProblem('canary', BOT)).toBeNull();
  });
});

test.describe("main's newest system merge", () => {
  test('the latest landed among the newest commit touching each folder', () => {
    const older = commit('c'.repeat(40), minutesAgo(90));
    const newest = commit(M, minutesAgo(5));
    expect(newestSystemMerge([older, newest])).toEqual(newest);
    expect(newestSystemMerge([])).toBeNull();
  });

  test(`at most ${MAX_CHECKED} commits are read: the merge and those just after it, then main's newest`, () => {
    const merge = commit(M, minutesAgo(60));
    const after = Array.from({ length: 20 }, (_, i) => commit(String(i).padStart(40, '0'), minutesAgo(59 - i)));
    expect(commitsToRead(merge, after.slice(0, 3))).toEqual([merge, ...after.slice(0, 3)]);
    const read = commitsToRead(merge, after);
    expect(read).toHaveLength(MAX_CHECKED);
    expect(read[0]).toEqual(merge);
    expect(read.at(-1)).toEqual(after.at(-1));
  });
});

test.describe('the canaries of the newest system merge', () => {
  const merge = commit(M, minutesAgo(5));
  const now = new Date();

  test('both green: passed', () => {
    expect(canaryState({ merge, checks: [check('developer', 'success'), check('reviewer', 'success')], now }).state).toBe('passed');
  });

  test('one missing within 30 minutes: pending, naming it, until 30 minutes after the merge', () => {
    const s = canaryState({ merge, checks: [check('developer', 'success')], now });
    expect(s).toMatchObject({ state: 'pending', missing: ['reviewer'] });
    if (s.state === 'pending') expect(Date.parse(s.until) - Date.parse(merge.at)).toBe(CANARY_WAIT_MINUTES * 60_000);
  });

  test('one red: failed at once, linking its run', () => {
    const red = check('reviewer', 'failure');
    const s = canaryState({ merge, checks: [check('developer', 'success'), red], now });
    expect(s).toMatchObject({ state: 'failed', failed: [{ role: 'reviewer', why: 'failed', url: red.details_url }] });
  });

  test('still running 30 minutes after the merge counts as failed', () => {
    const at = new Date('2026-12-12T08:00:00Z');
    const after = (m: number) => new Date(at.getTime() + m * 60_000);
    const s = canaryState({ merge: commit(M, at.toISOString()), checks: [check('developer', 'success')], now: after(CANARY_WAIT_MINUTES) });
    expect(s).toMatchObject({ state: 'failed', failed: [{ role: 'reviewer', why: 'timeout', url: null }] });
    expect(canaryState({ merge: commit(M, at.toISOString()), checks: [], now: after(CANARY_WAIT_MINUTES - 1) }).state).toBe('pending');
  });

  test("the newest result of each decides (a canary run again by hand), and only chesamel-bot's finished checks count", () => {
    expect(canaryState({ merge, checks: [check('developer', 'failure'), check('developer', 'success'), check('reviewer', 'success')], now }).state).toBe('passed');
    expect(canaryState({ merge, checks: [check('developer', 'success'), check('developer', 'failure'), check('reviewer', 'success')], now }).state).toBe('failed');
    const forged = [check('developer', 'success', { app: { slug: 'github-actions' } }), check('reviewer', 'success', { app: null })];
    expect(canaryState({ merge, checks: forged, now })).toMatchObject({ state: 'pending', missing: ['developer', 'reviewer'] });
    expect(canaryState({ merge, checks: [check('developer', 'success'), check('reviewer', 'success', { status: 'in_progress', conclusion: null })], now }).state).toBe('pending');
  });

  test('no system merge on main: nothing to wait for', () => {
    expect(canaryState({ merge: null, checks: [], now })).toEqual({ state: 'none' });
  });
});

test.describe('the hold (plan())', () => {
  const ready = (number: number, role = 'developer'): Ticket => ({ number, open: true, author: BOT, labels: [`role:${role}`, 'ready-for-agent'], openBlockers: [] });
  const workflows = new Set(['developer', 'harness-developer'].map(roleWorkflow));
  const merge = commit(M, minutesAgo(5));

  test('plan() starts no frontier ticket while the newest listed merge lacks two passing canaries', () => {
    for (const checks of [[], [check('developer', 'success')], [check('developer', 'success'), check('reviewer', 'failure')]]) {
      const held = canaryHold(canaryState({ merge, checks, now: new Date() }), []);
      expect(held).toContain('#1300');
      const p = plan([ready(7), ready(8, 'harness-developer')], workflows, null, null, null, null, held);
      expect(p.start).toEqual([]);
      expect(p.held).toBe(held);
    }
  });

  test('two passing canaries, or no system merge, lift it; an open breaker issue holds on its own', () => {
    const passed = canaryState({ merge, checks: [check('developer', 'success'), check('reviewer', 'success')], now: new Date() });
    expect(canaryHold(passed, [])).toBeNull();
    expect(canaryHold({ state: 'none' }, [])).toBeNull();
    expect(plan([ready(7)], workflows, null, null, null, null, canaryHold(passed, [])).start).toEqual([{ ticket: 7, role: 'developer' }]);
    const breaker = canaryHold(passed, [44, 41]);
    expect(breaker).toContain('#41');
    expect(plan([ready(7)], workflows, null, null, null, null, breaker).start).toEqual([]);
  });

  test("the breaker label is engine.ts's, the one the watchdog treats as a hold", () => {
    expect(BREAKER).toBe('breaker');
    expect(HEALTH_BREAKER).toBe(BREAKER);
  });
});

test.describe('the watch: one breaker issue and one #web-pm item, never two', () => {
  const merge = commit(M, minutesAgo(40));
  const failed = canaryState({ merge, checks: [check('developer', 'failure')], now: new Date() });

  test('pending waits, passed wakes the fill, failed opens the breaker once', () => {
    expect(watchStep(canaryState({ merge: commit(M, minutesAgo(1)), checks: [], now: new Date() }), false)).toEqual({ do: 'wait' });
    expect(watchStep(canaryState({ merge, checks: [check('developer', 'success'), check('reviewer', 'success')], now: new Date() }), false)).toEqual({ do: 'wake' });
    expect(watchStep(failed, false)).toEqual({ do: 'breaker' });
    expect(watchStep(failed, true).do).toBe('stop');
    expect(watchStep({ state: 'none' }, false).do).toBe('stop');
  });

  test("a breaker issue for this merge is found by chesamel-bot's mark, open or closed", () => {
    const body = `${breakerMark(M)}\nrest`;
    expect(breakerOpenedFor([{ user: { login: BOT }, body }], M)).toBe(true);
    expect(breakerOpenedFor([{ user: { login: 'someone' }, body }], M)).toBe(false);
    expect(breakerOpenedFor([{ user: { login: BOT }, body: `${breakerMark(LATER)}\n` }], M)).toBe(false);
    expect(breakerOpenedFor([{ user: { login: BOT }, body: `quoted ${breakerMark(M)}` }], M)).toBe(false);
  });

  test('the issue names the merge, its pull request and the failed run, labelled breaker and needs-human, @mentioning the Project Manager', () => {
    if (failed.state !== 'failed') throw new Error('expected failed');
    const i = breakerIssue({ merge: failed.merge, failed: failed.failed, repo: 'o/r', run: 'https://github.com/o/r/actions/runs/9' });
    expect(i.labels).toEqual([BREAKER, NEEDS_HUMAN]);
    expect(i.body.split('\n')[0]).toBe(breakerMark(M));
    expect(i.title).toContain('#1300');
    expect(i.body).toContain('@JagpalSinghKooner');
    expect(i.body).toContain(`https://github.com/o/r/commit/${M}`);
    expect(i.body).toContain(failed.failed[0].url!);
    expect(i.body).toContain('`Canary (reviewer)`: no result 30 minutes after the merge');
    const text = breakerText({ issue: 50, merge: failed.merge, failed: failed.failed, repo: 'o/r' });
    expect(text).toContain('<https://github.com/o/r/pull/1300|#1300>');
    expect(text).toContain('<https://github.com/o/r/issues/50|#50>');
    expect(text).toContain(`<${failed.failed[0].url}|run>`);
  });

  test("the breaker's needs-human posts no second #web-pm item: the watch's own post is the one", () => {
    const step = labelItem({ label: NEEDS_HUMAN, number: 50, pr: false, title: 'Canary failed', labels: [BREAKER, NEEDS_HUMAN], repo: 'o/r' });
    expect(step.do).toBe('skip');
    expect(labelItem({ label: NEEDS_HUMAN, number: 51, pr: false, title: 'T', labels: [NEEDS_HUMAN], repo: 'o/r' }).do).toBe('post');
    expect(readFileSync('.github/agents/slack-pm-post.ts', 'utf8')).toContain("own.includes(BREAKER)) return say(");
  });

  test("passing sends chesamel-bot's kind freed, which the dispatcher accepts", () => {
    const p = passedPayload(merge);
    expect(p).toMatchObject({ kind: 'freed', ticket: null, actor: BOT });
    expect(payloadProblem(p)).toBeNull();
    expect(senderProblem('freed', BOT)).toBeNull();
  });
});

// #1358: main's head collects hundreds of skipped check runs within minutes,
// listed newest first, so one unfiltered page of 100 loses the canaries.
test.describe('readCanaryState(): the canaries are found however many other check runs the commit has (#1358)', () => {
  const merge = commit(M, minutesAgo(5));
  /** A stand-in for GitHub's API: the check-runs list honours check_name, per_page (default 30, at most 100) and page, newest first. */
  function fakeGitHub(runs: CanaryCheckRun[]) {
    const paths: string[] = [];
    const get = async <T>(path: string): Promise<T> => {
      paths.push(path);
      const url = new URL(path, 'https://api.github.com');
      if (url.pathname === '/commits' && url.searchParams.get('path') === '.github/agents') return [apiCommit(merge)] as T;
      if (url.pathname === '/commits') return [] as T;
      if (url.pathname === `/compare/${merge.sha}...main`) return { commits: [] } as T;
      // #1291: the merge's files say which canaries it started; engine.ts alone starts only the two.
      if (url.pathname === `/commits/${merge.sha}`) return { files: [{ filename: '.github/agents/engine.ts' }] } as T;
      if (url.pathname === `/commits/${merge.sha}/check-runs`) {
        const name = url.searchParams.get('check_name');
        const perPage = Math.min(Number(url.searchParams.get('per_page') ?? 30), 100);
        const page = Number(url.searchParams.get('page') ?? 1);
        const listed = [...runs].sort((a, b) => b.id - a.id).filter((r) => !name || r.name === name);
        return { total_count: listed.length, check_runs: listed.slice((page - 1) * perPage, page * perPage) } as T;
      }
      throw new Error(`unexpected ${path}`);
    };
    return { get, paths };
  }
  /** The canaries first, then `n` skipped jobs after them, so GitHub lists those ahead. */
  const withOthers = (canaries: CanaryCheckRun[], n: number): CanaryCheckRun[] => [
    ...canaries,
    ...Array.from({ length: n }, () => ({ id: nextId++, name: 'skipped job', status: 'completed', conclusion: 'skipped', app: { slug: 'github-actions' } })),
  ];

  test('with 500 other check runs listed ahead, two passing canaries lift the hold', async () => {
    const { get, paths } = fakeGitHub(withOthers([check('developer', 'success'), check('reviewer', 'success')], 500));
    const state = await readCanaryState(get, new Date());
    expect(state.state).toBe('passed');
    expect(canaryHold(state, [])).toBeNull();
    // Asked by name, one call per canary: never the whole list.
    const reads = paths.filter((p) => p.includes('/check-runs'));
    expect(reads).toEqual([
      `/commits/${M}/check-runs?check_name=Canary%20(developer)&filter=all&per_page=100`,
      `/commits/${M}/check-runs?check_name=Canary%20(reviewer)&filter=all&per_page=100`,
    ]);
  });

  test('with 500 other check runs, a failed canary still holds, and so does a missing one', async () => {
    const failed = await readCanaryState(fakeGitHub(withOthers([check('developer', 'success'), check('reviewer', 'failure')], 500)).get, new Date());
    expect(failed).toMatchObject({ state: 'failed', failed: [{ role: 'reviewer', why: 'failed' }] });
    expect(canaryHold(failed, [])).toContain('Canary (reviewer)');
    const missing = await readCanaryState(fakeGitHub(withOthers([check('developer', 'success')], 500)).get, new Date());
    expect(missing).toMatchObject({ state: 'pending', missing: ['reviewer'] });
    expect(canaryHold(missing, [])).toContain('Canary (reviewer)');
  });

  test("only chesamel-bot's check of the name counts, as before", async () => {
    const forged = check('reviewer', 'success', { app: { slug: 'github-actions' } });
    const state = await readCanaryState(fakeGitHub(withOthers([check('developer', 'success'), forged], 500)).get, new Date());
    expect(state).toMatchObject({ state: 'pending', missing: ['reviewer'] });
  });
});

// ---------------------------------------------------------------------------
// The scripts, against a stand-in GitHub and Slack that log every call.

interface Route {
  match: string;
  method?: string;
  body: unknown;
}

function run(script: string, routes: Route[], env: Record<string, string>, event?: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'canary-hold-'));
  try {
    const log = join(dir, 'calls.log');
    const summary = join(dir, 'summary.md');
    writeFileSync(log, '');
    writeFileSync(summary, '');
    const eventPath = join(dir, 'event.json');
    writeFileSync(eventPath, JSON.stringify(event ?? {}));
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method ?? 'GET';
  const path = url.host === 'slack.com' ? url.pathname : url.pathname.replace('/repos/o/r', '') + url.search;
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, path, body: init.body ? String(init.body) : '' }) + '\\n');
  if (url.host === 'slack.com') return new Response(JSON.stringify({ ok: true, ts: '1.2', channel: 'C' }), { status: 200, headers: { 'content-type': 'application/json' } });
  const r = routes.find((r) => path.startsWith(r.match) && (r.method ?? 'GET') === method) ?? { body: method === 'GET' ? [] : {} };
  return new Response(JSON.stringify(r.body), { status: 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve(script)], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'x', GITHUB_EVENT_PATH: eventPath, GITHUB_STEP_SUMMARY: summary, GITHUB_RUN_ID: '9', ...env },
      encoding: 'utf8',
      timeout: 30_000,
    });
    const calls = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { method: string; path: string; body: string });
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const apiCommit = (c: MainCommit) => ({ sha: c.sha, commit: { message: `${c.subject}\n\nbody`, committer: { date: c.at } } });
/** main's newest commit touching .github/agents is `merge`; the other folders have none. */
const canaryRoutes = (merge: MainCommit, checks: CanaryCheckRun[]): Route[] => [
  { match: '/commits?sha=main&path=.github%2Fagents&', body: [apiCommit(merge)] },
  { match: `/compare/${merge.sha}...main`, body: { commits: [] } },
  { match: `/commits/${merge.sha}/check-runs`, body: { check_runs: checks } },
];
const writes = (calls: { method: string; path: string }[]) => calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`);

test.describe('canary-start.ts: after-merge sends kind canary for the merge commit', () => {
  const pull = (files: string[]): Route[] => [
    { match: '/pulls/1300/files', body: files.map((filename) => ({ filename })) },
    { match: '/pulls/1300', body: { merged_at: '2026-12-12T08:00:00Z', merge_commit_sha: M } },
  ];

  test('a merge touching a listed path sends one canary, for the merge commit', () => {
    const r = run('.github/agents/canary-start.ts', pull(['src/pages/index.astro', '.github/agents/engine.ts']), { PR_NUMBER: '1300' });
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual(['POST /dispatches']);
    const sent = JSON.parse(r.calls.find((c) => c.method === 'POST')!.body);
    expect(sent.client_payload).toEqual(canaryPayload({ sha: M, pull: 1300 }));
  });

  test("#1291: a merge touching role-designer.yml sends the Designer's canary too; one touching only engine.ts the first two", () => {
    const r = run('.github/agents/canary-start.ts', pull(['.github/workflows/role-designer.yml']), { PR_NUMBER: '1300' });
    expect(r.status, r.out).toBe(0);
    expect(JSON.parse(r.calls.find((c) => c.method === 'POST')!.body).client_payload.canary.workflows).toEqual(['developer', 'reviewer', 'designer']);
    const engine = run('.github/agents/canary-start.ts', pull(['.github/agents/engine.ts']), { PR_NUMBER: '1300' });
    expect(JSON.parse(engine.calls.find((c) => c.method === 'POST')!.body).client_payload.canary.workflows).toEqual(['developer', 'reviewer']);
  });

  test('a rename out of scripts/ counts by its old name', () => {
    const r = run('.github/agents/canary-start.ts', [{ match: '/pulls/1300/files', body: [{ filename: 'docs/agents/x.mjs', previous_filename: 'scripts/x.mjs' }] }, ...pull([])], { PR_NUMBER: '1300' });
    expect(writes(r.calls)).toEqual(['POST /dispatches']);
  });

  test('a merge touching only src/** sends none', () => {
    const r = run('.github/agents/canary-start.ts', pull(['src/pages/index.astro', 'src/content/blog/a.md']), { PR_NUMBER: '1300' });
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(r.out).toContain('no canary');
  });
});

test.describe('canary-watch.ts', () => {
  const env = { SLACK_BOT_TOKEN: 'xoxb', CANARY_POLL_MS: '1' };

  test('a failed canary opens one breaker issue and posts one #web-pm item', () => {
    const merge = commit(M, minutesAgo(5));
    const r = run('.github/agents/canary-watch.ts', [...canaryRoutes(merge, [check('developer', 'failure'), check('reviewer', 'success')]), { match: '/issues', method: 'POST', body: { number: 50 } }], env);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual(['POST /labels', 'POST /issues', 'POST /api/chat.postMessage']);
    const opened = JSON.parse(r.calls.find((c) => c.path === '/issues' && c.method === 'POST')!.body);
    expect(opened.labels).toEqual([BREAKER, NEEDS_HUMAN]);
    expect(opened.body.split('\n')[0]).toBe(breakerMark(M));
    expect(JSON.parse(r.calls.find((c) => c.path.endsWith('chat.postMessage'))!.body).channel).toBe('C0CQ4R2MXMZ');
  });

  test('a canary with no result 30 minutes after the merge does the same', () => {
    const merge = commit(M, minutesAgo(CANARY_WAIT_MINUTES + 1));
    const r = run('.github/agents/canary-watch.ts', [...canaryRoutes(merge, [check('developer', 'success')]), { match: '/issues', method: 'POST', body: { number: 50 } }], env);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual(['POST /labels', 'POST /issues', 'POST /api/chat.postMessage']);
    expect(JSON.parse(r.calls.find((c) => c.path === '/issues' && c.method === 'POST')!.body).body).toContain('no result 30 minutes after the merge');
  });

  test('never two: a breaker issue for this merge already opened (even closed) means no issue and no post', () => {
    const merge = commit(M, minutesAgo(5));
    const existing = { number: 50, state: 'closed', user: { login: BOT }, labels: [{ name: BREAKER }], body: `${breakerMark(M)}\n…` };
    const r = run('.github/agents/canary-watch.ts', [...canaryRoutes(merge, [check('developer', 'failure')]), { match: `/issues?state=all&labels=${BREAKER}`, body: [existing] }], env);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
  });

  test('both passing wakes the fill once (kind freed), and opens nothing', () => {
    const merge = commit(M, minutesAgo(5));
    const r = run('.github/agents/canary-watch.ts', canaryRoutes(merge, [check('developer', 'success'), check('reviewer', 'success')]), env);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual(['POST /dispatches']);
    expect(JSON.parse(r.calls.find((c) => c.method === 'POST')!.body).client_payload).toMatchObject({ kind: 'freed', actor: BOT });
  });
});

test.describe("dispatch.ts: the fill holds; fix rounds and rebases don't", () => {
  const WORKFLOWS = ['developer', 'coordinator'].map((r) => ({ path: `.github/workflows/${roleWorkflow(r)}`, state: 'active' }));
  const ticket = (number: number, labels: string[]) => ({ number, title: `T${number}`, state: 'open', user: { login: BOT }, body: '', labels: labels.map((name) => ({ name })) });
  const base = (open: unknown[]): Route[] => [
    { match: '/actions/workflows?', body: { workflows: WORKFLOWS } },
    { match: '/issues?state=open&per_page=100&page=1', body: open },
    { match: '/issues/7/dependencies/blocked_by', body: [] },
    { match: '/issues/7/parent', body: ticket(1, ['change-request']) },
    { match: '/issues/7', body: ticket(7, ['role:developer', 'ready-for-agent']) },
  ];
  const fill = (routes: Route[], kind = 'freed') =>
    run('.github/agents/dispatch.ts', routes, { STEP: 'fill', DRY_RUN: '1' }, { client_payload: { kind, ticket: null, actor: BOT, message: 'x' }, sender: { login: BOT } });
  const open = [ticket(7, ['role:developer', 'ready-for-agent'])];

  test('pending canaries: nothing starts, and the summary says why', () => {
    const r = fill([...canaryRoutes(commit(M, minutesAgo(5)), [check('developer', 'success')]), ...base(open)]);
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('Held: ');
    expect(r.out).toContain('Canary (reviewer)');
    expect(r.out).not.toContain('would start');
  });

  test('a failed canary: nothing starts', () => {
    const r = fill([...canaryRoutes(commit(M, minutesAgo(5)), [check('developer', 'success'), check('reviewer', 'failure')]), ...base(open)]);
    expect(r.status, r.out).toBe(0);
    expect(r.out).not.toContain('would start');
  });

  test('an open breaker issue: nothing starts, with no canary read', () => {
    const r = fill(base([...open, ticket(41, [BREAKER, NEEDS_HUMAN])]));
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('the breaker #41 is open');
    expect(r.out).not.toContain('would start');
    expect(r.calls.some((c) => c.path.startsWith('/commits'))).toBe(false);
  });

  test('two passing canaries: the ticket starts', () => {
    const r = fill([...canaryRoutes(commit(M, minutesAgo(5)), [check('developer', 'success'), check('reviewer', 'success')]), ...base(open)]);
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('(dry run) would start role-developer.yml {"ticket":"7","mode":"build"}');
  });

  test("#1291: a merge that touched role-designer.yml holds until the Designer's canary passes too", () => {
    const merge = commit(M, minutesAgo(5));
    const files = { match: `/commits/${M}`, body: { files: [{ filename: '.github/workflows/role-designer.yml' }] } };
    const two = [check('developer', 'success'), check('reviewer', 'success')];
    // The check-runs route goes first, so `/commits/<sha>` alone matches only the merge's files.
    const held = fill([...canaryRoutes(merge, two), files, ...base(open)]);
    expect(held.status, held.out).toBe(0);
    expect(held.out).toContain('Canary (designer)');
    expect(held.out).not.toContain('would start');
    const passed = fill([...canaryRoutes(merge, [...two, check('designer', 'success')]), files, ...base(open)]);
    expect(passed.out).toContain('(dry run) would start role-developer.yml {"ticket":"7","mode":"build"}');
  });

  test('a full queue reads no canary at all', () => {
    const flying = [1, 2, 3].map((n) => ticket(10 + n, ['role:developer', 'in-progress', 'ready-for-agent']));
    const r = fill([...canaryRoutes(commit(M, minutesAgo(5)), []), ...base([...flying, ...open])]);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.some((c) => c.path.startsWith('/commits'))).toBe(false);
  });

  for (const kind of ['fix', 'rebase'] as const) {
    test(`a ${kind} round still starts while the canaries fail`, () => {
      const r = run(
        '.github/agents/dispatch.ts',
        [...canaryRoutes(commit(M, minutesAgo(5)), [check('reviewer', 'failure')]), ...base(open)],
        { STEP: 'event', DRY_RUN: '1' },
        { client_payload: { kind, ticket: 7, actor: BOT, message: '70' }, sender: { login: BOT } },
      );
      expect(r.status, r.out).toBe(0);
      expect(r.out).toContain(`(dry run) would start role-developer.yml {"ticket":"7","mode":"${kind}"}`);
      expect(r.calls.some((c) => c.path.startsWith('/commits'))).toBe(false);
    });
  }
});

test.describe('dispatcher.yml', () => {
  const wf = parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8'));

  test('after-merge starts the canaries after the stale step, even when a step above failed', () => {
    const steps = wf.jobs['after-merge'].steps as { name?: string; run?: string; if?: string; env?: Record<string, string> }[];
    const at = steps.findIndex((s) => s.run === 'node .github/agents/canary-start.ts');
    expect(at).toBeGreaterThan(steps.findIndex((s) => s.run === 'node .github/agents/stale-mark.ts'));
    expect(steps[at].if).toContain('!cancelled()');
    expect(steps[at].env?.GITHUB_TOKEN).toBe('${{ steps.token.outputs.token }}');
  });

  test("canary-watch runs on chesamel-bot's kind canary only, a later merge's cancelling an earlier one's, with no write of its own", () => {
    const job = wf.jobs['canary-watch'];
    expect(job.if).toContain("github.event.client_payload.kind == 'canary'");
    expect(job.if).toContain("github.event.sender.login == 'chesamel-bot[bot]'");
    expect(job.concurrency).toEqual({ group: 'canary-watch', 'cancel-in-progress': true });
    // The job token only reads the check runs; chesamel-bot's token holds no Checks permission in the dispatcher.
    expect(job.permissions).toEqual({ checks: 'read' });
    const mint = (job.steps as { id?: string; with?: Record<string, string> }[]).find((s) => s.id === 'token')!.with!;
    expect(Object.keys(mint).filter((k) => k.startsWith('permission-')).sort()).toEqual(['permission-contents', 'permission-issues']);
    expect(job.environment).toBe('agents');
    expect(JOBS['dispatcher.yml:canary-watch']).toBe('bot');
    expect(readFileSync('.github/workflows/dispatcher.yml', 'utf8')).not.toMatch(/^\s*-?\s*cron:/m);
  });
});
