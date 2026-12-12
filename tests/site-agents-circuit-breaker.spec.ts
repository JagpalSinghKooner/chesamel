import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import {
  AGENT_WORKFLOWS,
  BREAKER_STEPS,
  CIRCUIT_MARK,
  CLOSE_OUT_JOBS,
  SELF_CHECK_MESSAGE,
  TRIP_MINUTES,
  TRIP_RUNS,
  breakerIssue,
  breakerText,
  candidates,
  isCircuitBreaker,
  lastTrip,
  openCircuitBreaker,
  readMore,
  restartComment,
  restartMark,
  runOutcome,
  selfCheckPayload,
  selfCheckState,
  selfCheckStep,
  selfCheckText,
  subjectOf,
  tripOf,
  uncounted,
  waitsForBreaker,
  type ApiRun,
  type CountedRun,
} from '../.github/agents/breaker-rules';
import { labelledIssue, outcomeOf } from '../.github/agents/breaker-outcome';
import { BOT, BREAKER, NEEDS_HUMAN, PROJECT_MANAGER, RESTART_WAITING, breakerClosedMessage, payloadProblem, toPayload } from '../.github/agents/engine';
import { breakerCloseProblem, proofNeeded, senderProblem } from '../.github/agents/dispatch-sender';
import { breakerMark, type CanaryCheckRun } from '../.github/agents/canary-hold';
import { canaryCheck } from '../.github/agents/canary-rules';
import { JOBS } from '../.github/agents/apps';
import { breakerWaits, needsYou } from '../.github/agents/status-rules';

// #1292 (ADR-0020 decision 4): 3 agent runs failing in a row within 60
// minutes hold the queue with a `breaker` issue, post once in #web-pm, and
// start the canaries; a pass closes it by itself, a failure holds it for the
// Project Manager, whose resume restarts every ticket it stopped.

const T0 = Date.parse('2026-12-12T10:00:00Z');
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();
let nextId = 100;
const counted = (outcome: CountedRun['outcome'], minutes: number, title = `Developer: build #${nextId}`): CountedRun => ({ id: nextId++, title, url: `https://github.com/o/r/actions/runs/${nextId}`, ended: at(minutes), outcome });

test.describe('the trip: 3 failures in a row within 60 minutes', () => {
  test('three failures within 60 minutes trip it, newest first', () => {
    const runs = [counted('failed', 0), counted('failed', 20), counted('failed', 60)];
    expect(tripOf(runs)?.map((r) => r.ended)).toEqual([at(60), at(20), at(0)]);
    expect(TRIP_RUNS).toBe(3);
    expect(TRIP_MINUTES).toBe(60);
  });

  test('two failures do not', () => {
    expect(tripOf([counted('failed', 0), counted('failed', 5)])).toBeNull();
  });

  test('three spread over 61 minutes do not', () => {
    expect(tripOf([counted('failed', 0), counted('failed', 30), counted('failed', 61)])).toBeNull();
  });

  test('a run that ended well between them resets the count', () => {
    expect(tripOf([counted('failed', 0), counted('failed', 5), counted('ok', 6), counted('failed', 10)])).toBeNull();
    // Three after the success still trip.
    expect(tripOf([counted('ok', 0), counted('failed', 5), counted('failed', 6), counted('failed', 10)])).not.toBeNull();
  });

  test('a usage-limit wait or a needs-info stop neither counts nor resets', () => {
    expect(tripOf([counted('failed', 0), counted('none', 2), counted('failed', 5), counted('none', 7), counted('failed', 10)])?.length).toBe(3);
    expect(tripOf([counted('failed', 0), counted('none', 2), counted('failed', 5)])).toBeNull();
  });

  test('breaker.ts stops reading once a run ended well, three failed, or the next is over 60 minutes older', () => {
    const next = { id: 1, title: 'x', url: '', ended: at(0) };
    expect(readMore([], next)).toBe(true);
    expect(readMore([counted('ok', 50)], next)).toBe(false);
    expect(readMore([counted('failed', 50), counted('failed', 40), counted('failed', 30)], next)).toBe(false);
    expect(readMore([counted('failed', 60)], next)).toBe(true);
    expect(readMore([counted('failed', 61)], next)).toBe(false);
    expect(readMore([counted('none', 200)], next)).toBe(true);
    expect(readMore([counted('failed', 10)], undefined)).toBe(false);
  });

  test("a run's outcome comes from which marker step ran in its close-out job", () => {
    const step = (name: string, conclusion: string | null) => ({ steps: [{ name: 'Report', conclusion: 'success' }, { name, conclusion }] });
    expect(runOutcome([step(BREAKER_STEPS.failed, 'success')])).toBe('failed');
    expect(runOutcome([step(BREAKER_STEPS.ok, 'success')])).toBe('ok');
    expect(runOutcome([step(BREAKER_STEPS.failed, 'skipped'), step(BREAKER_STEPS.ok, 'skipped')])).toBe('none');
    expect(runOutcome([{ steps: null }])).toBe('none');
  });

  test("a close-out's outcome: a wait wins, then a failed step or needs-human, then a needs-info stop, else ok", () => {
    const seen = { needsHuman: false, asked: false, waited: false, exitCode: 0 };
    expect(outcomeOf(seen)).toBe('ok');
    expect(outcomeOf({ ...seen, needsHuman: true })).toBe('failed');
    expect(outcomeOf({ ...seen, exitCode: 1 })).toBe('failed');
    expect(outcomeOf({ ...seen, asked: true })).toBe('none');
    expect(outcomeOf({ ...seen, waited: true, exitCode: 1 })).toBe('none');
    expect(labelledIssue('/issues/12/labels')).toBe(12);
    expect(labelledIssue('/issues/12/comments')).toBeNull();
  });

  test('only runs after the last trip count, never a watch or a canary, each once, newest first', () => {
    const run = (id: number, title: string, minutes: number): ApiRun => ({ id, display_title: title, html_url: `u${id}`, updated_at: at(minutes), status: 'completed', conclusion: 'failure' });
    const got = candidates([run(1, 'Developer: build #5', 0), run(2, 'Coordinator: watch', 1), run(3, 'Developer: canary #', 2), run(4, 'Agent review: canary', 3), run(5, 'Agent review: #40 swept', 4), run(5, 'Agent review: #40 swept', 4), run(6, 'Designer: build #9', -10)], at(-5));
    expect(got.map((r) => r.id)).toEqual([5, 1]);
    expect(uncounted('Coordinator: watch')).toBe(true);
    expect(uncounted('Coordinator: refresh #12')).toBe(false);
    expect(subjectOf('Agent review: #40 swept')).toBe(40);
    expect(subjectOf('Coordinator: watch')).toBeNull();
  });

  test('one streak trips once: the newest circuit breaker issue, open or closed, sets where counting starts', () => {
    const mine = (created: string, state = 'closed') => ({ number: 1, state, user: { login: BOT }, labels: [{ name: BREAKER }], body: `${CIRCUIT_MARK}\n…`, created_at: created });
    const canary = { number: 2, state: 'open', user: { login: BOT }, labels: [{ name: BREAKER }], body: `${breakerMark('a'.repeat(40))}\n…`, created_at: at(50) };
    expect(lastTrip([mine(at(0)), mine(at(30)), canary])).toBe(at(30));
    expect(lastTrip([canary])).toBeNull();
    expect(openCircuitBreaker([mine(at(0)), canary])).toBeNull();
    expect(openCircuitBreaker([{ ...mine(at(0), 'open'), number: 7 }])).toBe(7);
    expect(isCircuitBreaker({ user: { login: 'someone' }, body: CIRCUIT_MARK })).toBe(false);
  });
});

test.describe('on a trip: one issue, one #web-pm item, the canaries', () => {
  const runs = [counted('failed', 10, 'Developer: build #11'), counted('failed', 5, 'Agent review: #40 swept'), counted('failed', 0, 'Designer: build #13')];
  const merge = { sha: 'c'.repeat(40), at: at(-30), subject: 'Change how agents run (#1300) (#1301)' };

  test('the issue is labelled breaker and needs-human, marked, names the runs and the last system merge, and @mentions the Project Manager', () => {
    const i = breakerIssue({ runs, merge, repo: 'o/r', run: 'https://github.com/o/r/actions/runs/9' });
    expect(i.labels).toEqual([BREAKER, NEEDS_HUMAN]);
    expect(i.body.split('\n')[0]).toBe(CIRCUIT_MARK);
    expect(i.body.split('\n')[0]).not.toBe(breakerMark(merge.sha));
    expect(i.body).toContain(`@${PROJECT_MANAGER}`);
    for (const r of runs) expect(i.body).toContain(`[${r.title}](${r.url})`);
    expect(i.body).toContain('#1301');
    expect(isCircuitBreaker({ user: { login: BOT }, body: i.body })).toBe(true);
  });

  test('the #web-pm item names the three runs and the last system merge', () => {
    const text = breakerText({ issue: 70, runs, merge, repo: 'o/r' });
    for (const r of runs) expect(text).toContain(`<${r.url}|${r.title}>`);
    expect(text).toContain('<https://github.com/o/r/pull/1301|#1301>');
    expect(text).toContain('<https://github.com/o/r/issues/70|#70>');
  });

  test('the self-check is kind canary for both canaries, from chesamel-bot, which the dispatcher accepts', () => {
    const p = selfCheckPayload(70, 'd'.repeat(40));
    expect(p.canary).toEqual({ sha: 'd'.repeat(40), workflows: ['developer', 'reviewer'] });
    expect(payloadProblem(p)).toBeNull();
    expect(senderProblem('canary', BOT)).toBeNull();
    expect(p.message.startsWith(SELF_CHECK_MESSAGE)).toBe(true);
  });

  const head = { sha: 'd'.repeat(40), at: at(0), subject: '' };
  const check = (role: string, conclusion: string, minutes: number): CanaryCheckRun => ({ id: nextId++, name: canaryCheck(role), status: 'completed', conclusion, app: { slug: 'chesamel-bot' }, completed_at: at(minutes) });

  test('both canaries passing after the trip close it; one failing keeps it open', () => {
    const passed = selfCheckState({ head, checks: [check('developer', 'success', 5), check('reviewer', 'success', 6)], now: new Date(T0 + 7 * 60_000) });
    expect(selfCheckStep(passed, true)).toEqual({ do: 'pass' });
    const failed = selfCheckState({ head, checks: [check('developer', 'failure', 5), check('reviewer', 'success', 6)], now: new Date(T0 + 7 * 60_000) });
    expect(selfCheckStep(failed, true)).toEqual({ do: 'fail' });
    expect(selfCheckText({ issue: 70, passed: false, state: failed, tickets: [], md: true })).toContain('stays open');
    expect(selfCheckText({ issue: 70, passed: true, state: passed, tickets: [11], md: true })).toContain(`#11 stay stopped (\`${NEEDS_HUMAN}\`)`);
  });

  test('a pass from before the trip never counts, and no result in 30 minutes is a failure', () => {
    const early = selfCheckState({ head, checks: [check('developer', 'success', -5), check('reviewer', 'success', -5)], now: new Date(T0 + 60_000) });
    expect(selfCheckStep(early, true)).toEqual({ do: 'wait' });
    const late = selfCheckState({ head, checks: [check('developer', 'success', 5)], now: new Date(T0 + 31 * 60_000) });
    expect(selfCheckStep(late, true)).toEqual({ do: 'fail' });
  });

  test('a breaker issue the Project Manager closed meanwhile stops the self-check', () => {
    expect(selfCheckStep({ state: 'pending', merge: head, missing: ['developer'], until: at(30) }, false).do).toBe('stop');
  });
});

test.describe('resume: the Project Manager restarts every waiting ticket; chesamel-bot never does', () => {
  const comment = (login: string, body: string, minutes: number) => ({ user: { login }, body, created_at: at(minutes) });

  test("a ticket waits for the breaker while it is restart-waiting and the breaker's comment is chesamel-bot's newest", () => {
    const stop = comment(BOT, '@pm, the build run stopped', 0);
    expect(waitsForBreaker([NEEDS_HUMAN, RESTART_WAITING], [stop, comment(BOT, restartComment(70), 1)])).toBe(true);
    expect(restartComment(70).startsWith(restartMark(70))).toBe(true);
    // The self-check passed: restart-waiting came off, so no resume restarts it.
    expect(waitsForBreaker([NEEDS_HUMAN], [stop, comment(BOT, restartComment(70), 1)])).toBe(false);
    // A later stop asked something new.
    expect(waitsForBreaker([NEEDS_HUMAN, RESTART_WAITING], [comment(BOT, restartComment(70), 1), comment(BOT, 'stopped again', 2)])).toBe(false);
  });

  test("the forwarder turns only the Project Manager's own close of a breaker issue into resume", () => {
    const issue = { number: 70, labels: [{ name: BREAKER }, { name: NEEDS_HUMAN }] };
    expect(toPayload('issues', { action: 'closed', sender: { login: PROJECT_MANAGER }, issue })).toEqual({ kind: 'resume', ticket: null, actor: PROJECT_MANAGER, message: breakerClosedMessage(70) });
    expect(toPayload('issues', { action: 'closed', sender: { login: BOT }, issue })).toBeNull();
  });

  test("the dispatcher reads the close again: the Project Manager's counts, chesamel-bot's after a passing self-check doesn't", () => {
    expect(proofNeeded({ kind: 'resume', ticket: null, message: breakerClosedMessage(70) }, 'github-actions[bot]')).toEqual({ read: 'breaker-close', issue: 70 });
    const closed = { number: 70, state: 'closed', labels: [{ name: BREAKER }] };
    const closedBy = (login: string) => [{ event: 'labeled', actor: { login: BOT }, label: { name: BREAKER }, created_at: at(0) }, { event: 'closed', actor: { login }, created_at: at(5) }];
    expect(breakerCloseProblem(closed, closedBy(PROJECT_MANAGER))).toBeNull();
    expect(breakerCloseProblem(closed, closedBy(BOT))).toContain(`closed by ${BOT}`);
    expect(breakerCloseProblem({ ...closed, state: 'open' }, closedBy(PROJECT_MANAGER))).toContain('still open');
    expect(breakerCloseProblem({ ...closed, labels: [] }, closedBy(PROJECT_MANAGER))).toContain("isn't a breaker issue");
  });
});

test.describe('the status issue', () => {
  test('an open breaker issue shows under Needs you, once', () => {
    const w = breakerWaits([{ number: 70, title: 'Circuit breaker: 3 agent runs failed in a row', created_at: at(0), labels: [{ name: BREAKER }, { name: NEEDS_HUMAN }] }]);
    expect(w).toEqual([{ number: 70, title: 'Circuit breaker: 3 agent runs failed in a row', why: 'breaker', pr: false, labels: [BREAKER, NEEDS_HUMAN], since: at(0) }]);
    expect(needsYou(w)).toContain('holds the queue (`breaker`)');
  });

  test('status.ts lists breaker issues and leaves out their needs-human line', () => {
    const src = readFileSync('.github/agents/status.ts', 'utf8');
    expect(src).toContain('breakerWaits(');
    expect(src).toContain('if (breakers.some((b) => b.number === i.number)) continue;');
  });
});

// ---------------------------------------------------------------------------
// The workflows.

const yaml = (file: string) => parse(readFileSync(`.github/workflows/${file}`, 'utf8')) as {
  name: string;
  on: Record<string, any>;
  jobs: Record<string, { if?: string; permissions?: Record<string, string>; steps: { id?: string; name?: string; if?: string; run?: string; env?: Record<string, string> }[] }>;
};

test.describe('the workflows', () => {
  for (const file of AGENT_WORKFLOWS) {
    test(`${file}'s close-out step says how the run ended, and its two marker steps follow it`, () => {
      const job = yaml(file).jobs[CLOSE_OUT_JOBS[file]];
      const steps = job.steps;
      const at = steps.findIndex((s) => s.id === 'closeout');
      expect(at).toBeGreaterThan(-1);
      expect(String(steps[at].env?.BREAKER_OUTCOME)).toMatch(/^(1|\$\{\{ needs\.gate\.outputs\.go == 'review' && '1' \|\| '' \}\})$/);
      expect(steps[at + 1].name).toBe(BREAKER_STEPS.failed);
      expect(steps[at + 1].if).toContain("steps.closeout.outcome == 'failure' || steps.closeout.outputs.breaker == 'failed'");
      expect(steps[at + 2].name).toBe(BREAKER_STEPS.ok);
      expect(steps[at + 2].if).toContain("steps.closeout.outputs.breaker == 'ok'");
    });
  }

  test("the Coordinator's watch and a review the Reviewer didn't run never mark", () => {
    const coordinator = yaml('role-coordinator.yml').jobs.apply.steps.filter((s) => (Object.values(BREAKER_STEPS) as string[]).includes(s.name ?? ''));
    for (const s of coordinator) expect(s.if).toContain("inputs.mode != 'watch'");
    const review = yaml('review.yml').jobs.verdict.steps.filter((s) => (Object.values(BREAKER_STEPS) as string[]).includes(s.name ?? ''));
    for (const s of review) expect(s.if).toContain("needs.gate.outputs.go == 'review'");
  });

  test('breaker.yml runs after every agent workflow, on events only, reading with its job token and writing as chesamel-bot', () => {
    const w = yaml('breaker.yml');
    const names = AGENT_WORKFLOWS.map((f) => yaml(f).name).sort();
    expect([...w.on.workflow_run.workflows].sort()).toEqual(names);
    expect(Object.keys(w.on)).toEqual(['workflow_run']);
    expect(readFileSync('.github/workflows/breaker.yml', 'utf8')).not.toMatch(/^\s*-?\s*cron:/m);
    expect(w.jobs.count.permissions).toEqual({ actions: 'read' });
    expect(w.jobs['self-check'].permissions).toEqual({ checks: 'read' });
    expect(w.jobs.count.if).toContain("'Coordinator: watch'");
    expect(w.jobs.count.if).toContain("': canary'");
    expect(JOBS['breaker.yml:count']).toBe('bot');
    expect(JOBS['breaker.yml:self-check']).toBe('bot');
  });

  test("the canary watch skips the self-check's canaries, so a failed self-check opens no second breaker", () => {
    const watch = yaml('dispatcher.yml').jobs['canary-watch'];
    expect(watch.if).toContain(`!startsWith(github.event.client_payload.message, '${SELF_CHECK_MESSAGE}')`);
  });

  test("the forwarder lets a breaker issue's close through", () => {
    expect(yaml('forwarder.yml').jobs.forward.if).toContain("contains(github.event.issue.labels.*.name, 'breaker')");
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
  const dir = mkdtempSync(join(tmpdir(), 'circuit-breaker-'));
  try {
    const log = join(dir, 'calls.log');
    const output = join(dir, 'output');
    writeFileSync(log, '');
    writeFileSync(output, '');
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
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'x', JOB_TOKEN: 'j', GITHUB_EVENT_PATH: eventPath, GITHUB_OUTPUT: output, GITHUB_RUN_ID: '9', ...env },
      encoding: 'utf8',
      timeout: 30_000,
    });
    const calls = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { method: string; path: string; body: string });
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, output: existsSync(output) ? readFileSync(output, 'utf8') : '' };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const writes = (calls: { method: string; path: string }[]) => calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`);
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
const marker = (outcome: 'failed' | 'ok') => ({ jobs: [{ steps: [{ name: BREAKER_STEPS[outcome], conclusion: 'success' }] }] });
const apiRun = (id: number, title: string, ago: number) => ({ id, display_title: title, html_url: `https://github.com/o/r/actions/runs/${id}`, updated_at: minutesAgo(ago), status: 'completed', conclusion: 'failure' });
const stopped = (n: number, extra: string[] = []) => ({ number: n, title: `Ticket ${n}`, state: 'open', user: { login: BOT }, body: null, labels: [NEEDS_HUMAN, ...extra].map((name) => ({ name })) });

test.describe('breaker.ts count', () => {
  const env = { STEP: 'count', RUN_ID: '103', SLACK_BOT_TOKEN: 'xoxb' };
  const runsRoute = (runs: ReturnType<typeof apiRun>[]): Route[] => [
    { match: '/actions/workflows/role-developer.yml/runs', body: { workflow_runs: runs } },
    { match: '/actions/workflows/', body: { workflow_runs: [] } },
  ];

  test('a run that ended well does nothing', () => {
    const r = run('.github/agents/breaker.ts', [{ match: '/actions/runs/103/jobs', body: marker('ok') }], env);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(r.calls.map((c) => c.path)).toEqual(['/actions/runs/103/jobs?filter=latest&per_page=100']);
  });

  test('a third failure within 60 minutes opens one issue, posts once, holds each stopped ticket and starts the canaries', () => {
    const r = run(
      '.github/agents/breaker.ts',
      [
        { match: '/actions/runs/101/jobs', body: marker('failed') },
        { match: '/actions/runs/102/jobs', body: marker('failed') },
        { match: '/actions/runs/103/jobs', body: marker('failed') },
        ...runsRoute([apiRun(101, 'Developer: build #11', 30), apiRun(102, 'Developer: build #12', 20), apiRun(103, 'Developer: build #13', 1)]),
        { match: '/commits/main', body: { sha: 'd'.repeat(40) } },
        { match: '/issues', method: 'POST', body: { number: 70, created_at: '2026-12-12T10:00:00Z' } },
        { match: '/issues/11', body: stopped(11) },
        { match: '/issues/12', body: stopped(12) },
        { match: '/issues/13', body: stopped(13, [RESTART_WAITING]) },
      ],
      env,
    );
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([
      'POST /labels',
      'POST /issues',
      'POST /api/chat.postMessage',
      // #13 already waits, so only #12 and #11 are held.
      'POST /issues/12/labels',
      'POST /issues/12/comments',
      'POST /issues/11/labels',
      'POST /issues/11/comments',
      'POST /dispatches',
    ]);
    const opened = JSON.parse(r.calls.find((c) => c.path === '/issues' && c.method === 'POST')!.body);
    expect(opened.labels).toEqual([BREAKER, NEEDS_HUMAN]);
    expect(opened.body.split('\n')[0]).toBe(CIRCUIT_MARK);
    expect(JSON.parse(r.calls.find((c) => c.path === '/issues/12/labels')!.body).labels).toEqual([RESTART_WAITING]);
    expect(JSON.parse(r.calls.find((c) => c.path === '/issues/12/comments')!.body).body).toBe(restartComment(70));
    expect(JSON.parse(r.calls.find((c) => c.path === '/dispatches')!.body).client_payload).toEqual(selfCheckPayload(70, 'd'.repeat(40)));
    expect(r.output).toContain('tripped=70\n');
    expect(r.output).toContain(`sha=${'d'.repeat(40)}\n`);
    expect(r.output).toContain('ts=1.2\n');
  });

  test('three failures spread over 61 minutes open nothing', () => {
    const r = run(
      '.github/agents/breaker.ts',
      [
        { match: '/actions/runs/101/jobs', body: marker('failed') },
        { match: '/actions/runs/102/jobs', body: marker('failed') },
        { match: '/actions/runs/103/jobs', body: marker('failed') },
        ...runsRoute([apiRun(101, 'Developer: build #11', 62), apiRun(102, 'Developer: build #12', 20), apiRun(103, 'Developer: build #13', 1)]),
      ],
      env,
    );
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(r.out).toContain('No trip');
  });

  test('while a circuit breaker is open, a later stopped ticket waits too, and nothing new opens', () => {
    const open = { number: 70, state: 'open', user: { login: BOT }, labels: [{ name: BREAKER }], body: `${CIRCUIT_MARK}\n…`, created_at: minutesAgo(10) };
    const r = run(
      '.github/agents/breaker.ts',
      [
        { match: '/actions/runs/103/jobs', body: marker('failed') },
        { match: `/issues?state=all&labels=${BREAKER}`, body: [open] },
        ...runsRoute([apiRun(103, 'Developer: build #13', 1)]),
        { match: '/issues/13', body: stopped(13) },
      ],
      env,
    );
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual(['POST /issues/13/labels', 'POST /issues/13/comments']);
  });
});

test.describe('breaker.ts self-check', () => {
  const sha = 'd'.repeat(40);
  const env = { STEP: 'self-check', ISSUE: '70', AT: minutesAgo(5), SHA: sha, SLACK_CHANNEL: 'C1', SLACK_TS: '1.1', SLACK_BOT_TOKEN: 'xoxb', BREAKER_POLL_MS: '1' };
  const checks = (developer: string) => [
    { id: 1, name: canaryCheck('developer'), status: 'completed', conclusion: developer, app: { slug: 'chesamel-bot' }, completed_at: minutesAgo(1), details_url: 'https://github.com/o/r/actions/runs/5' },
    { id: 2, name: canaryCheck('reviewer'), status: 'completed', conclusion: 'success', app: { slug: 'chesamel-bot' }, completed_at: minutesAgo(1) },
  ];
  const routes = (developer: string): Route[] => [
    { match: `/compare/${sha}...main`, body: { commits: [] } },
    { match: `/commits/${sha}/check-runs`, body: { check_runs: checks(developer) } },
    { match: `/issues?state=open&labels=${RESTART_WAITING}`, body: [stopped(11, [RESTART_WAITING]), stopped(12, [RESTART_WAITING])] },
    { match: '/issues/11/comments', body: [{ user: { login: BOT }, created_at: minutesAgo(4), body: restartComment(70) }] },
    { match: '/issues/12/comments', body: [{ user: { login: BOT }, created_at: minutesAgo(4), body: restartComment(69) }] },
    { match: '/issues/70', body: { number: 70, state: 'open', labels: [{ name: BREAKER }] } },
  ];

  test("both canaries pass: restart-waiting comes off this breaker's tickets, it comments, closes the issue and replies in the thread", () => {
    const r = run('.github/agents/breaker.ts', routes('success'), env);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([`DELETE /issues/11/labels/${RESTART_WAITING}`, 'POST /issues/70/comments', 'PATCH /issues/70', 'POST /api/chat.postMessage']);
    expect(JSON.parse(r.calls.find((c) => c.method === 'PATCH')!.body).state).toBe('closed');
    expect(JSON.parse(r.calls.find((c) => c.path.endsWith('chat.postMessage'))!.body).thread_ts).toBe('1.1');
  });

  test('a canary fails: it comments and replies, and the issue stays open', () => {
    const r = run('.github/agents/breaker.ts', routes('failure'), env);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual(['POST /issues/70/comments', 'POST /api/chat.postMessage']);
    expect(JSON.parse(r.calls.find((c) => c.path === '/issues/70/comments')!.body).body).toContain('stays open');
  });
});

test.describe("dispatch.ts resume after a breaker issue's close", () => {
  const event = (sender: string) => ({ client_payload: { kind: 'resume', ticket: null, actor: PROJECT_MANAGER, message: breakerClosedMessage(70) }, sender: { login: sender } });
  const closedBy = (login: string) => [{ event: 'closed', actor: { login }, created_at: minutesAgo(1) }];
  const waiting = { ...stopped(12, [RESTART_WAITING, 'role:developer']) };
  const routes = (closer: string, breakers: unknown[] = []): Route[] => [
    { match: '/issues/70/events', body: closedBy(closer) },
    { match: '/issues/70', body: { number: 70, state: 'closed', labels: [{ name: BREAKER }] } },
    { match: '/actions/workflows', body: { workflows: [{ path: '.github/workflows/role-developer.yml', state: 'active' }] } },
    { match: `/issues?state=open&labels=${BREAKER}`, body: breakers },
    { match: `/issues?state=open&labels=${NEEDS_HUMAN}`, body: [waiting] },
    { match: `/issues?state=open&labels=${RESTART_WAITING}`, body: [waiting] },
    { match: '/issues/12/comments', body: [{ user: { login: BOT }, created_at: minutesAgo(20), body: 'stopped' }, { user: { login: BOT }, created_at: minutesAgo(10), body: restartComment(70) }] },
    { match: '/issues/12/sub_issues', body: [] },
    { match: '/issues/12', body: waiting },
  ];

  test("the Project Manager's close restarts every ticket the breaker stopped", () => {
    const r = run('.github/agents/dispatch.ts', routes(PROJECT_MANAGER), { STEP: 'event' }, event('github-actions[bot]'));
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([`DELETE /issues/12/labels/${NEEDS_HUMAN}`, `DELETE /issues/12/labels/${RESTART_WAITING}`]);
  });

  test("chesamel-bot's own close restarts none", () => {
    const r = run('.github/agents/dispatch.ts', routes(BOT), { STEP: 'event' }, event('github-actions[bot]'));
    expect(r.status).toBe(1);
    expect(r.out).toContain('Refused');
    expect(writes(r.calls)).toEqual([]);
  });

  test('a ticket keeps waiting while a circuit breaker is still open (a pause resumed meanwhile)', () => {
    const open = { number: 71, state: 'open', user: { login: BOT }, labels: [{ name: BREAKER }], body: `${CIRCUIT_MARK}\n…` };
    const r = run('.github/agents/dispatch.ts', routes(PROJECT_MANAGER, [open]), { STEP: 'event' }, event('github-actions[bot]'));
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
  });
});

test.describe('breaker-outcome.ts at exit', () => {
  function exit(code: string) {
    const dir = mkdtempSync(join(tmpdir(), 'breaker-outcome-'));
    try {
      const output = join(dir, 'output');
      writeFileSync(output, '');
      const mod = pathToFileURL(resolve('.github/agents/breaker-outcome.ts')).href;
      const res = spawnSync(process.execPath, ['--input-type=module', '-e', `import * as b from ${JSON.stringify(mod)}; b.writeOutcomeAtExit(); ${code}`], {
        env: { PATH: process.env.PATH ?? '', BREAKER_OUTCOME: '1', GITHUB_OUTPUT: output, TICKET: '12' },
        encoding: 'utf8',
      });
      return { status: res.status, output: readFileSync(output, 'utf8') };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test('writes breaker=<outcome> once, from what the close-out did', () => {
    expect(exit('').output).toBe('breaker=ok\n');
    expect(exit(`b.noteLabels('/issues/40/labels', { labels: ['${NEEDS_HUMAN}'] });`).output).toBe('breaker=failed\n');
    expect(exit(`b.noteLabels('/issues/12/labels', { labels: ['needs-info'] });`).output).toBe('breaker=none\n');
    // The Coordinator's go-ahead question on another ticket isn't this run's stop.
    expect(exit(`b.noteLabels('/issues/13/labels', { labels: ['needs-info'] });`).output).toBe('breaker=ok\n');
    expect(exit('b.noteWait();').output).toBe('breaker=none\n');
    expect(exit("b.noteStopLabels(['needs-human']);").output).toBe('breaker=failed\n');
    expect(exit('process.exitCode = 1;').output).toBe('breaker=failed\n');
    expect(exit("throw new Error('boom');").output).toBe('breaker=failed\n');
  });
});
