// #373: the Project Manager's alerts reach #web-pm as well as GitHub (the
// Project Manager, 8 Dec: "production-red, consolidation-failed and
// needs-human each post to #web-pm through .github/agents/slack.ts").
// production-red and needs-human ride #865's `web-pm` job (status.yml, a
// labeled event); a `consolidation-failed` issue is posted by Consolidation's
// own Alert job, which alone knows when it opens or is commented. Docs in
// docs/agents/slack/alerts.md.

import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import { CONSOLIDATION_FAILED, PM_EVENT_TYPE, consolidationAlertItem, labelItem, pmItemMessage, pmItemOf } from '../.github/agents/slack-pm.ts';
import { ALERT_LABEL } from '../.github/agents/consolidation-rules.ts';
import { BOT } from '../.github/agents/engine.ts';
import { parseChannels } from '../.github/agents/slack-intake.ts';

const REPO = 'o/r';
const WEB_PM = parseChannels(readFileSync('.github/policy/channels.json', 'utf8')).find((c) => c.kind === 'project-manager')!.id;
const label = (labels: string[], name = 'needs-human') => labelItem({ label: name, number: 400, pr: false, title: 'Consolidation run failed', labels, repo: REPO });

test.describe('which alerts reach #web-pm (#373)', () => {
  test("production-red's and a ticket's needs-human post through the web-pm job, as #865 built", () => {
    expect(label(['production-red', 'needs-human'])).toMatchObject({ do: 'post', item: { kind: 'production-red' } });
    expect(label(['needs-human', 'role:developer'])).toMatchObject({ do: 'post', item: { kind: 'needs-human' } });
  });

  test("a consolidation-failed issue's needs-human is left to the Alert job, so it is posted once", () => {
    expect(CONSOLIDATION_FAILED).toBe(ALERT_LABEL);
    expect(label([ALERT_LABEL, 'needs-human'])).toMatchObject({ do: 'skip' });
  });

  test('each Alert outcome is one item: opened, failed again, succeeded again', () => {
    const opened = pmItemMessage(consolidationAlertItem({ event: 'opened', number: 400, repo: REPO }));
    expect(opened.text).toContain('Consolidation failed');
    expect(opened.text).toContain('https://github.com/o/r/issues/400');
    expect(opened.blocks).toHaveLength(1); // no button
    expect(opened.metadata).toEqual({ event_type: PM_EVENT_TYPE, event_payload: { kind: 'consolidation-failed', number: 400, pr: false } });
    expect(pmItemOf({ bot_id: 'B1', metadata: opened.metadata })).toEqual({ kind: 'consolidation-failed', number: 400, pr: false });

    const again = pmItemMessage(consolidationAlertItem({ event: 'again', number: 400, repo: REPO }));
    expect(again.text).toContain('failed again');
    const fine = pmItemMessage(consolidationAlertItem({ event: 'succeeded', number: 400, repo: REPO }));
    expect(fine.text).toContain('succeeded');
    expect(fine.text).toMatch(/close the issue/i);
    // Nothing from the issue's body (the error) goes to Slack: the link has it.
    for (const m of [opened, again, fine]) expect(m.text).not.toMatch(/```|Error:/);
  });
});

// ---------------------------------------------------------------- consolidation-alert.ts against a stand-in GitHub and Slack

type Route = { match: string; method?: string; body: unknown; status?: number };

function runScript(script: string, routes: Route[], env: Record<string, string>, slack: unknown = { ok: true, ts: '1.2' }) {
  const dir = mkdtempSync(join(tmpdir(), 'slack-alerts-'));
  try {
    const log = join(dir, 'calls.jsonl');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (url, init = {}) => {
  const method = init.method ?? 'GET';
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, url: String(url), body: init.body ? String(init.body) : '' }) + '\\n');
  if (String(url).startsWith('https://slack.com/')) return new Response(JSON.stringify(${JSON.stringify(slack)}), { status: 200, headers: { 'content-type': 'application/json' } });
  const r = routes.find((r) => String(url).includes(r.match) && (r.method ?? 'GET') === method);
  if (!r) return new Response(method === 'GET' ? '[]' : '{}', { status: method === 'GET' ? 200 : 201, headers: { 'content-type': 'application/json' } });
  return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve(`.github/agents/${script}`)], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: REPO, GITHUB_TOKEN: 'bot', SLACK_BOT_TOKEN: 'xoxb', RUN_URL: 'https://github.com/o/r/actions/runs/9', ...env },
      encoding: 'utf8',
    });
    let calls: { method: string; url: string; body: string }[] = [];
    try {
      calls = readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l));
    } catch {}
    const posts = calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body));
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, posts };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const runAlert = (routes: Route[], env: Record<string, string>, slack?: unknown) => runScript('consolidation-alert.ts', routes, env, slack);

const openAlert = { number: 400, title: 'Consolidation run failed', user: { login: BOT }, labels: [{ name: ALERT_LABEL }, { name: 'needs-human' }] };

test.describe('consolidation-alert.ts tells #web-pm (#373)', () => {
  test('a failed run that opens the alert issue posts one message linking it', () => {
    const r = runAlert([{ match: '/repos/o/r/issues', method: 'POST', body: { number: 401 } }], { DECIDE: 'success', APPLY: 'failure', ERROR: 'Error: secret detail' });
    expect(r.status, r.out).toBe(0);
    expect(r.posts).toHaveLength(1);
    expect(r.posts[0].channel).toBe(WEB_PM);
    expect(r.posts[0].text).toContain('https://github.com/o/r/issues/401');
    expect(r.posts[0].text).not.toContain('secret detail');
    expect(r.posts[0].metadata.event_payload).toEqual({ kind: 'consolidation-failed', number: 401, pr: false });
  });

  test('a failure commented on the open issue posts "failed again"; a later success posts that it succeeded', () => {
    const again = runAlert([{ match: 'labels=consolidation-failed', body: [openAlert] }], { DECIDE: 'success', APPLY: 'failure', ERROR: 'Error: cap' });
    expect(again.status, again.out).toBe(0);
    expect(again.posts).toHaveLength(1);
    expect(again.posts[0].text).toContain('failed again');
    expect(again.posts[0].text).toContain('https://github.com/o/r/issues/400');

    const fine = runAlert([{ match: 'labels=consolidation-failed', body: [openAlert] }], { DECIDE: 'success', APPLY: 'success' });
    expect(fine.status, fine.out).toBe(0);
    expect(fine.posts).toHaveLength(1);
    expect(fine.posts[0].text).toContain('succeeded');
  });

  test('nothing on GitHub, nothing in Slack: a successful run with no alert open, or a run not due', () => {
    expect(runAlert([], { DECIDE: 'success', APPLY: 'success' }).posts).toEqual([]);
    expect(runAlert([], { DECIDE: 'success', APPLY: 'skipped' }).posts).toEqual([]);
  });

  test("a Slack error is a warning: the job stays green and GitHub's alert still happens", () => {
    const r = runAlert([{ match: '/repos/o/r/issues', method: 'POST', body: { number: 401 } }], { DECIDE: 'failure', APPLY: 'skipped' }, { ok: false, error: 'channel_not_found' });
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('::warning::');
    expect(r.calls.some((c) => c.method === 'POST' && c.url.endsWith('/repos/o/r/issues'))).toBe(true);
  });

  test('with no SLACK_BOT_TOKEN it posts nothing and stays green', () => {
    const r = runAlert([{ match: '/repos/o/r/issues', method: 'POST', body: { number: 401 } }], { DECIDE: 'failure', APPLY: 'skipped', SLACK_BOT_TOKEN: '' });
    expect(r.status, r.out).toBe(0);
    expect(r.posts).toEqual([]);
  });
});

test("the web-pm job's script skips a consolidation-failed issue's needs-human at once, posting nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), 'slack-alerts-label-'));
  try {
    const path = join(dir, 'event.json');
    writeFileSync(path, JSON.stringify({ label: { name: 'needs-human' }, issue: { number: 400 } }));
    const r = runScript('slack-pm-post.ts', [{ match: '/issues/400', body: { ...openAlert, state: 'open', body: '' } }], { MODE: 'label', GITHUB_EVENT_PATH: path });
    expect(r.status, r.out).toBe(0);
    expect(r.posts).toEqual([]);
    expect(r.out).toContain('#373');
    expect(r.calls.some((c) => c.url.includes('/events') || c.url.includes('/comments'))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test.describe('the Alert job (#373)', () => {
  test("it gets SLACK_BOT_TOKEN and channels.json, and keeps its permissions and the cron line", () => {
    const w = parse(readFileSync('.github/workflows/consolidation.yml', 'utf8'));
    const job = w.jobs.alert;
    expect(job.environment).toBe('agents');
    expect(job.permissions).toEqual({});
    const checkout = job.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/checkout@'));
    expect(String(checkout.with['sparse-checkout'])).toContain('.github/policy');
    const step = job.steps.find((s: { run?: string }) => s.run === 'node .github/agents/consolidation-alert.ts');
    expect(step.env.SLACK_BOT_TOKEN).toBe('${{ secrets.SLACK_BOT_TOKEN }}');
    expect(w.on.schedule).toEqual([{ cron: '7 6 * * *' }]);
  });
});
