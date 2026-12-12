import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { evaluate, report, APPROVAL_ONLY_MARKER, type PolicyInput } from '../.github/policy/policy.ts';
import { pauseHold, readPause } from '../.github/policy/pause.ts';
import { JOBS } from '../.github/agents/apps.ts';
import {
  PAUSED_AUTO_MERGE,
  freezePlan,
  needsResumeRecord,
  notRearmedMessage,
  pauseStep,
  putBackComment,
  putBackMessage,
  rearmPlan,
  resumedMessage,
  type PausePull,
} from '../.github/agents/pause-rules.ts';
import { pmPressRecord } from '../.github/agents/slack-pm-close-pause.ts';

// #1165 (ADR-0019 decision 9, finding H4 on #1134): pause is a freeze. While
// an open issue carries `paused`, the `Policy check` holds every pull request
// but the Project Manager's and auto-merge is off on open pull requests,
// turned back on at resume. Only the Project Manager resumes; anyone else's
// unlabel or close is put back and posted in #web-pm, and every resume is
// posted there naming who and which run.

const PM = 'JagpalSinghKooner';
const BOT = 'chesamel-bot[bot]';

const green = (over: Partial<PolicyInput> = {}): PolicyInput => ({
  author: BOT,
  headSha: 'a'.repeat(40),
  body: 'Ticket: #1',
  commitMessages: ['Something (#1)'],
  files: [{ filename: 'src/pages/index.astro', status: 'modified' }],
  reviews: [],
  isChangeRequest: false,
  ...over,
});

test.describe('the Policy check holds while paused (#1165)', () => {
  test('a green agent pull request does not merge while paused: the check fails, approval only', () => {
    expect(evaluate(green()).conclusion).toBe('success');
    const held = evaluate(green({ paused: 77 }));
    expect(held.conclusion).toBe('failure');
    expect(held.failures.map((f) => f.rule)).toEqual(['paused']);
    expect(held.approvalOnly).toBe(true);
    const out = report(held);
    expect(out.title).toBe('Held while the team is paused (approval only)');
    expect(out.summary).toContain(APPROVAL_ONLY_MARKER);
    expect(out.summary).toContain('#77');
  });

  test("neither a green Agent review nor the Project Manager's approval clears it", () => {
    const approved = green({ paused: 77, agentReviewGreen: true, reviews: [{ user: PM, state: 'APPROVED', commit_id: 'a'.repeat(40), submitted_at: '2026-12-10T00:00:00Z' }] });
    expect(evaluate(approved).failures.map((f) => f.rule)).toEqual(['paused']);
  });

  test("the Project Manager's own pull request isn't held", () => {
    expect(evaluate(green({ author: PM, paused: 77 })).conclusion).toBe('success');
  });

  test('pauseHold is the oldest open paused issue; pull requests and closed issues never count', () => {
    const issue = (number: number, state: string, labels: string[], pr = false) => ({ number, state, labels: labels.map((name) => ({ name })), ...(pr ? { pull_request: {} } : {}) });
    expect(pauseHold([])).toBeNull();
    expect(pauseHold([issue(9, 'open', ['paused']), issue(4, 'open', ['paused']), issue(2, 'closed', ['paused']), issue(1, 'open', ['paused'], true)])).toBe(4);
    expect(pauseHold([issue(3, 'open', ['production-red'])])).toBeNull();
  });

  test('readPause reads the open paused issues once', async () => {
    const paths: string[] = [];
    const n = await readPause(async <T,>(path: string) => {
      paths.push(path);
      return [{ number: 12, state: 'open', labels: [{ name: 'paused' }] }] as T;
    });
    expect(n).toBe(12);
    expect(paths).toEqual(['/issues?state=open&labels=paused&per_page=100']);
  });

  test("run.ts reads the pause into the check's input", () => {
    const run = readFileSync('.github/policy/run.ts', 'utf8');
    expect(run).toMatch(/import \{ readPause \} from '\.\/pause\.ts'/);
    expect(run).toMatch(/input\.paused = await readPause\(/);
  });
});

test.describe('only the Project Manager resumes (#1165)', () => {
  const event = (action: string, sender: string, o: { label?: string; state?: string; labels?: string[] } = {}) => ({
    action,
    sender,
    label: o.label ? { name: o.label } : null,
    issue: { number: 40, state: o.state ?? 'open', labels: (o.labels ?? []).map((name) => ({ name })) },
  });

  test('chesamel-bot taking `paused` off does not resume: it is put back', () => {
    expect(pauseStep(event('unlabeled', BOT, { label: 'paused' }))).toEqual({ do: 'put-back', issue: 40, how: 'unlabel', who: BOT });
  });

  test("anyone else's unlabel is put back too", () => {
    expect(pauseStep(event('unlabeled', 'github-actions[bot]', { label: 'paused' }))).toMatchObject({ do: 'put-back', how: 'unlabel' });
    expect(pauseStep(event('unlabeled', 'someone', { label: 'paused' }))).toMatchObject({ do: 'put-back', how: 'unlabel' });
  });

  test("the Project Manager's unlabel or close resumes", () => {
    expect(pauseStep(event('unlabeled', PM, { label: 'paused' }))).toEqual({ do: 'resume', issue: 40, how: 'unlabel', who: PM });
    expect(pauseStep(event('closed', PM, { state: 'closed', labels: ['paused'] }))).toEqual({ do: 'resume', issue: 40, how: 'close', who: PM });
  });

  test("chesamel-bot's close resumes only with chesamel-records' record of the press (#1240); anyone else's close is put back", () => {
    const closed = event('closed', BOT, { state: 'closed', labels: ['paused'] });
    expect(needsResumeRecord(closed)).toBe(true);
    // The record read and found: the #web-pm resume.
    expect(pauseStep(closed, null)).toEqual({ do: 'resume', issue: 40, how: 'close', who: BOT });
    // No record, or one not read: put back, saying why.
    expect(pauseStep(closed, '#40 has no record')).toEqual({ do: 'put-back', issue: 40, how: 'close', who: BOT, why: '#40 has no record' });
    expect(pauseStep(closed)).toMatchObject({ do: 'put-back', how: 'close', who: BOT, why: expect.stringContaining("wasn't read") });
    expect(pauseStep(event('closed', 'chesamel-ops[bot]', { state: 'closed', labels: ['paused'] }), null)).toEqual({ do: 'put-back', issue: 40, how: 'close', who: 'chesamel-ops[bot]' });
    // A record never lets chesamel-bot unlabel, and only chesamel-bot's close is read for one.
    expect(pauseStep(event('unlabeled', BOT, { label: 'paused' }), null)).toMatchObject({ do: 'put-back', how: 'unlabel' });
    expect(needsResumeRecord(event('closed', PM, { state: 'closed', labels: ['paused'] }))).toBe(false);
    expect(needsResumeRecord(event('closed', BOT, { state: 'closed', labels: ['bug'] }))).toBe(false);
    const why = putBackMessage({ issue: 40, how: 'close', who: BOT, repo: 'o/r', run: 'https://run', why: '#40 has no record' });
    expect(why).toContain('#40 has no record');
    expect(why).toContain('Resume on GitHub instead');
    expect(putBackComment({ how: 'close', who: BOT, why: '#40 has no record' })).toContain('#40 has no record');
  });

  test('pausing, and events that never paused, are told apart', () => {
    expect(pauseStep(event('labeled', BOT, { label: 'paused' }))).toEqual({ do: 'pause', issue: 40 });
    expect(pauseStep(event('opened', BOT, { labels: ['paused'] }))).toEqual({ do: 'pause', issue: 40 });
    expect(pauseStep(event('reopened', BOT, { labels: ['paused'] }))).toEqual({ do: 'pause', issue: 40 });
    expect(pauseStep(event('labeled', BOT, { label: 'paused', state: 'closed' })).do).toBe('none');
    expect(pauseStep(event('unlabeled', BOT, { label: 'paused', state: 'closed' })).do).toBe('none');
    expect(pauseStep(event('labeled', PM, { label: 'needs-human', labels: ['paused'] })).do).toBe('none');
    expect(pauseStep(event('closed', BOT, { state: 'closed', labels: ['bug'] })).do).toBe('none');
  });

  test('the #web-pm messages name who and which run', () => {
    const run = 'https://github.com/o/r/actions/runs/5';
    const resumed = resumedMessage({ issue: 40, how: 'close', who: PM, repo: 'o/r', run });
    expect(resumed).toContain(PM);
    expect(resumed).toContain(run);
    expect(resumed).toContain('https://github.com/o/r/issues/40');
    expect(resumedMessage({ issue: 40, how: 'close', who: BOT, repo: 'o/r', run })).toContain('#web-pm');
    const back = putBackMessage({ issue: 40, how: 'unlabel', who: BOT, repo: 'o/r', run });
    expect(back).toContain(BOT);
    expect(back).toContain(run);
    expect(back).toMatch(/put back/i);
    expect(putBackComment({ how: 'close', who: 'x' })).toMatch(/only the Project Manager resumes/i);
  });
});

test.describe('auto-merge off while paused, back on at resume (#1165)', () => {
  const pull = (number: number, o: Partial<PausePull> = {}): PausePull => ({ number, autoMerge: false, labels: [], ticketLabels: [], files: ['src/pages/a.astro'], ...o });

  test('pausing marks and turns off every open pull request with auto-merge on', () => {
    const plan = freezePlan([pull(1, { autoMerge: true }), pull(2), pull(3, { autoMerge: true, labels: [PAUSED_AUTO_MERGE] })]);
    expect(plan).toEqual({ mark: [1], disable: [1, 3] });
  });

  test('resume re-arms auto-merge where it was on, and only there', () => {
    const plan = rearmPlan([pull(1, { labels: [PAUSED_AUTO_MERGE] }), pull(2), pull(3, { labels: [PAUSED_AUTO_MERGE], autoMerge: true })]);
    expect(plan.rearm).toEqual([1]);
    expect(plan.unmark).toEqual([1, 3]);
    expect(plan.skipped).toEqual([]);
  });

  test('never re-armed on a stopped pull request or ticket, or on a workflow change chesamel-bot cannot merge', () => {
    const plan = rearmPlan([
      pull(1, { labels: [PAUSED_AUTO_MERGE, 'needs-human'] }),
      pull(2, { labels: [PAUSED_AUTO_MERGE], ticketLabels: ['needs-info'] }),
      pull(3, { labels: [PAUSED_AUTO_MERGE], files: ['.github/workflows/ci.yml'] }),
    ]);
    expect(plan.rearm).toEqual([]);
    expect(plan.unmark).toEqual([1, 2, 3]);
    expect(plan.skipped.map((s) => s.number)).toEqual([1, 2, 3]);
    expect(notRearmedMessage(plan.skipped, 'o/r', 'https://run')).toContain('https://github.com/o/r/pull/3');
  });
});

// pause-run.ts against a stand-in GitHub and Slack: every call is logged.
interface Call {
  method: string;
  url: string;
  body: Record<string, unknown> | null;
}
function runPause(env: Record<string, string>, routes: { method?: string; match: string; status?: number; body: unknown }[], event?: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'pause-run-'));
  try {
    const log = join(dir, 'calls.log');
    writeFileSync(log, '');
    const eventPath = join(dir, 'event.json');
    writeFileSync(eventPath, JSON.stringify(event ?? {}));
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  const method = init.method ?? 'GET';
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, url, body: init.body ? JSON.parse(init.body) : null }) + '\\n');
  if (url.startsWith('https://slack.com/')) return new Response(JSON.stringify({ ok: true, ts: '1.2' }), { status: 200, headers: { 'content-type': 'application/json' } });
  const r = routes.find((r) => (r.method ?? 'GET') === method && url.includes(r.match)) ?? { body: method === 'GET' ? [] : {} };
  return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve('.github/agents/pause-run.ts')], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'x', GITHUB_EVENT_PATH: eventPath, RUN_URL: 'https://github.com/o/r/actions/runs/5', SLACK_BOT_TOKEN: 'xoxb', ...env },
      encoding: 'utf8',
    });
    const calls: Call[] = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET' && !c.url.endsWith('/graphql') && !c.url.startsWith('https://slack.com/'));
const slackTexts = (calls: Call[]) => calls.filter((c) => c.url.startsWith('https://slack.com/')).map((c) => String(c.body?.text ?? ''));

test.describe('pause-run.ts (#1165)', () => {
  const unlabel = (sender: string) => ({ action: 'unlabeled', sender: { login: sender }, label: { name: 'paused' }, issue: { number: 40, state: 'open', labels: [] } });

  test('guard: chesamel-bot taking `paused` off puts it back and says so in #web-pm; it never resumes', () => {
    const r = runPause({ MODE: 'guard' }, [], unlabel(BOT));
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls).map((c) => `${c.method} ${c.url.replace('https://api.github.com/repos/o/r', '')}`)).toEqual(['POST /issues/40/labels', 'POST /issues/40/comments']);
    expect(writes(r.calls)[0].body).toEqual({ labels: ['paused'] });
    const [text] = slackTexts(r.calls);
    expect(text).toMatch(/put back/);
    expect(text).not.toMatch(/^Resumed/);
  });

  test("guard: the Project Manager's unlabel resumes, posted naming them and the run", () => {
    const r = runPause({ MODE: 'guard' }, [], unlabel(PM));
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    const [text] = slackTexts(r.calls);
    expect(text).toMatch(/^Resumed: JagpalSinghKooner took/);
    expect(text).toContain('actions/runs/5');
  });

  // #1240: chesamel-bot's close of a paused issue (the slack job's "resume" in #web-pm).
  const RECORDS = 'chesamel-records[bot]';
  const botClose = { action: 'closed', sender: { login: BOT }, issue: { number: 40, state: 'closed', labels: [{ name: 'paused' }], created_at: '2026-12-10T08:00:00Z' } };
  const paused = { event: 'labeled', label: { name: 'paused' }, actor: { login: BOT }, created_at: '2026-12-10T08:00:00Z' };
  const reopened = { event: 'reopened', actor: { login: BOT }, created_at: '2026-12-10T11:00:00Z' };
  const resumeRecord = (login: string, at: string) => ({ user: { login }, created_at: at, body: `${pmPressRecord({ press: 'resume', issue: 40, name: 'Jagpal' })}\n\n<!-- slack-record-by: run https://github.com/o/r/actions/runs/1 user U0PM action none -->` });
  const closeRoutes = (events: unknown[], comments: unknown[]) => [
    { match: '/issues/40/events', body: events },
    { match: '/issues/40/comments', body: comments },
  ];
  const path = (c: Call) => `${c.method} ${c.url.replace('https://api.github.com/repos/o/r', '').split('?')[0]}`;

  test("guard (#1240): chesamel-bot's close with chesamel-records' resume record, newer than the pause, resumes", () => {
    const r = runPause({ MODE: 'guard' }, closeRoutes([paused], [resumeRecord(RECORDS, '2026-12-10T10:00:00Z')]), botClose);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(slackTexts(r.calls)[0]).toMatch(/^Resumed: chesamel-bot\[bot\] closed/);
  });

  test("guard (#1240): chesamel-bot's close with no record is put back (reopened) and posted in #web-pm", () => {
    const r = runPause({ MODE: 'guard' }, closeRoutes([paused], []), botClose);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls).map(path)).toEqual(['PATCH /issues/40', 'POST /issues/40/comments']);
    expect(writes(r.calls)[0].body).toEqual({ state: 'open' });
    const [text] = slackTexts(r.calls);
    expect(text).toMatch(/put back/);
    expect(text).toContain('no chesamel-records[bot] record');
  });

  test("guard (#1240): a copy of the record posted as chesamel-bot doesn't count", () => {
    const r = runPause({ MODE: 'guard' }, closeRoutes([paused], [resumeRecord(BOT, '2026-12-10T10:00:00Z')]), botClose);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls).map(path)).toEqual(['PATCH /issues/40', 'POST /issues/40/comments']);
  });

  test('guard (#1240): a resume record older than the pause it would lift (the issue reopened since) is put back', () => {
    const r = runPause({ MODE: 'guard' }, closeRoutes([paused, reopened], [resumeRecord(RECORDS, '2026-12-10T10:00:00Z')]), botClose);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls).map(path)).toEqual(['PATCH /issues/40', 'POST /issues/40/comments']);
    expect(slackTexts(r.calls)[0]).toContain('older than the pause');
  });

  test('freeze: paused, auto-merge goes off on the pull request that had it, marked first', () => {
    const pr = (number: number, auto: boolean) => ({ id: `PR${number}`, number, headRefName: `${number}-x`, autoMergeRequest: auto ? { enabledAt: 'x' } : null, labels: { nodes: [] }, files: { nodes: [] } });
    const routes = [
      { match: '/issues?state=open&labels=paused', body: [{ number: 40, state: 'open', labels: [{ name: 'paused' }] }] },
      { method: 'POST', match: '/graphql', body: { data: { repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [pr(7, true), pr(8, false)] } } } } },
    ];
    const r = runPause({ MODE: 'freeze' }, routes);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls).map((c) => `${c.method} ${c.url.replace('https://api.github.com/repos/o/r', '')}`)).toEqual(['POST /labels', 'POST /issues/7/labels']);
    const mutations = r.calls.filter((c) => c.url.endsWith('/graphql') && String(c.body?.query).startsWith('mutation'));
    expect(mutations.map((c) => [String(c.body?.query).match(/^mutation\(\$id:ID!\)\{(\w+)/)?.[1], (c.body?.variables as { id: string }).id])).toEqual([['disablePullRequestAutoMerge', 'PR7']]);
  });

  test('freeze: resumed, auto-merge goes back on where the pause turned it off', () => {
    const marked = { id: 'PR7', number: 7, headRefName: '7-x', autoMergeRequest: null, labels: { nodes: [{ name: 'paused-auto-merge' }] }, files: { nodes: [{ path: 'src/a.astro' }] } };
    const routes = [
      { match: '/issues?state=open&labels=paused', body: [] },
      { match: '/issues/7', body: { number: 7, labels: [{ name: 'role:developer' }] } },
      { method: 'POST', match: '/graphql', body: { data: { repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [marked] } } } } },
    ];
    const r = runPause({ MODE: 'freeze' }, routes);
    expect(r.status, r.out).toBe(0);
    const mutations = r.calls.filter((c) => c.url.endsWith('/graphql') && String(c.body?.query).startsWith('mutation'));
    expect(mutations.map((c) => String(c.body?.query).match(/^mutation\(\$id:ID!\)\{(\w+)/)?.[1])).toEqual(['enablePullRequestAutoMerge']);
    expect(writes(r.calls).map((c) => `${c.method} ${c.url.replace('https://api.github.com/repos/o/r', '')}`)).toEqual(['DELETE /issues/7/labels/paused-auto-merge']);
  });

  test("freeze: resumed, a marked branch whose number isn't an issue (404) doesn't stop the rest", () => {
    const pr = (number: number, branch: string) => ({ id: `PR${number}`, number, headRefName: branch, autoMergeRequest: null, labels: { nodes: [{ name: 'paused-auto-merge' }] }, files: { nodes: [{ path: 'src/a.astro' }] } });
    const routes = [
      { match: '/issues?state=open&labels=paused', body: [] },
      { match: '/issues/99999', status: 404, body: { message: 'Not Found' } },
      { match: '/issues/7', body: { number: 7, labels: [{ name: 'role:developer' }] } },
      { method: 'POST', match: '/graphql', body: { data: { repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [pr(6, '99999-odd'), pr(7, '7-x')] } } } } },
    ];
    const r = runPause({ MODE: 'freeze' }, routes);
    expect(r.status, r.out).toBe(0);
    const mutations = r.calls.filter((c) => c.url.endsWith('/graphql') && String(c.body?.query).startsWith('mutation'));
    expect(mutations.map((c) => (c.body?.variables as { id: string }).id)).toEqual(['PR6', 'PR7']);
  });
});

test.describe('pause.yml (#1165)', () => {
  const workflow = parse(readFileSync('.github/workflows/pause.yml', 'utf8'));

  test('runs on the issue events that pause or resume, never a cron', () => {
    expect(workflow.on.issues.types).toEqual(expect.arrayContaining(['opened', 'reopened', 'closed', 'labeled', 'unlabeled']));
    expect(workflow.on.schedule).toBeUndefined();
    expect(workflow.permissions).toEqual({});
  });

  test('guard, then freeze, then every Policy check again', () => {
    const { guard, freeze, policy } = workflow.jobs;
    expect(guard.if).toContain("'paused'");
    expect(freeze.needs).toBe('guard');
    expect(freeze.concurrency.group).toBe('pause-freeze');
    expect(JSON.stringify(policy.steps)).toContain('gh workflow run policy.yml');
    expect(JSON.stringify(policy.steps)).toContain('gh-api-limit');
  });

  // The Agent review on #1242: freeze fails its job when one auto-merge or label
  // write is refused, and the pull request whose auto-merge stayed on is the very
  // one the re-run must hold. So the re-run waits for freeze but runs whatever it
  // ended in, as long as guard (a real pause or resume) succeeded.
  test('the Policy checks are re-run even when freeze fails, never when guard did not succeed', () => {
    const { policy } = workflow.jobs;
    expect(policy.needs).toEqual(['guard', 'freeze']);
    expect(policy.if).toContain('!cancelled()');
    expect(policy.if).toContain("needs.guard.result == 'success'");
    expect(policy.if).not.toContain('needs.freeze.result');
  });

  test("guard and freeze mint chesamel-bot's token from main only and run no model", () => {
    for (const name of ['guard', 'freeze']) {
      const job = workflow.jobs[name];
      expect(job.environment).toBe('agents');
      expect(JOBS[`pause.yml:${name}`]).toBe('bot');
      const text = JSON.stringify(job.steps);
      expect(text).toContain('secrets.CHESAMEL_BOT_APP_ID');
      expect(text).toContain('api-budget');
      expect(text).toContain('node .github/agents/pause-run.ts');
      expect(text).not.toContain('claude-code-action');
      expect(text).toContain('"ref":"main"');
    }
  });
});
