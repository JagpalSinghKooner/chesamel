import { test, expect } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import {
  FILES_SHOWN,
  branchProtectionAlert,
  keptSettings,
  mergeAlert,
  pullOfSubject,
  settingsAlert,
  settingsChanges,
  settingsLine,
  settingsOf,
  watchedFiles,
  withSettings,
  type Settings,
} from '../.github/agents/security-events.ts';
import { MARKER } from '../.github/agents/status-rules.ts';
import {
  BAD_SIGNATURE_ALERTED_KEY,
  BAD_SIGNATURE_KEY,
  BAD_SIGNATURE_LIMIT,
  BAD_SIGNATURE_WINDOW_SECONDS,
  badSignatureMessage,
  badSignatureStep,
  handle,
  type Deps,
  type Env,
  type Kv,
} from '../worker/src/relay.ts';

// #1170 (ADR-0019 decision 10, finding M12 on #1134): security events post
// one line with a link to #web-pm, names and links only, each once.

const REPO = 'JagpalSinghKooner/chesamel';
const RUN = 'https://github.com/JagpalSinghKooner/chesamel/actions/runs/1';
const SHA = 'a'.repeat(40);

test.describe('a merge that changes the system’s own files', () => {
  test('each watched folder alerts; nothing else does', () => {
    for (const f of ['.github/workflows/ci.yml', '.github/policy/policy.ts', '.github/agents/engine.ts', '.github/actions/gh-api-limit/gh.sh', 'worker/src/relay.ts'])
      expect(mergeAlert({ files: [f], sha: SHA, pull: 12, pusher: 'JagpalSinghKooner', repo: REPO, run: RUN }), f).not.toBeNull();
    for (const f of ['src/pages/index.astro', 'docs/agents/handoff.md', 'tests/site-agents-x.spec.ts', 'AGENTS.md', 'scripts/bot-token.mjs', '.github/CODEOWNERS', 'worker-notes.md'])
      expect(mergeAlert({ files: [f], sha: SHA, pull: 12, pusher: 'x', repo: REPO, run: RUN }), f).toBeNull();
    expect(mergeAlert({ files: [], sha: SHA, pull: null, pusher: 'x', repo: REPO, run: RUN })).toBeNull();
  });

  test('it names the areas, people.json and channels.json first, the files and links, and nothing more', () => {
    const text = mergeAlert({
      files: ['src/x.astro', '.github/policy/people.json', '.github/workflows/ci.yml', '.github/policy/channels.json', '.github/workflows/ci.yml'],
      sha: SHA,
      pull: 1246,
      pusher: 'chesamel-bot[bot]',
      repo: REPO,
      run: RUN,
    })!;
    expect(text).toBe(
      [
        `Security: a merge to main changed workflows, policy, including \`people.json\` and \`channels.json\`: <https://github.com/${REPO}/pull/1246|#1246> (<https://github.com/${REPO}/commit/${SHA}|aaaaaaa>), pushed by chesamel-bot[bot].`,
        '• `.github/policy/channels.json`',
        '• `.github/policy/people.json`',
        '• `.github/workflows/ci.yml`',
        `Run: ${RUN}`,
      ].join('\n'),
    );
  });

  test('a long list is cut, and a push with no pull request links the commit', () => {
    const files = Array.from({ length: FILES_SHOWN + 3 }, (_, i) => `.github/agents/f${String(i).padStart(2, '0')}.ts`);
    const text = mergeAlert({ files, sha: SHA, pull: null, pusher: '', repo: REPO, run: RUN })!;
    expect(text.split('\n').filter((l) => l.startsWith('• `'))).toHaveLength(FILES_SHOWN);
    expect(text).toContain('• and 3 more');
    expect(text).toContain(`changed agent code: <https://github.com/${REPO}/commit/${SHA}|aaaaaaa>, pushed by unknown.`);
    expect(watchedFiles(['worker/b.ts', 'worker/a.ts', 'worker/a.ts'])).toEqual(['worker/a.ts', 'worker/b.ts']);
  });

  test('the pull request comes from the squash subject’s last (#n)', () => {
    expect(pullOfSubject('Pause freezes merges (#1165) (#1242)')).toBe(1242);
    expect(pullOfSubject('Merge branch main')).toBeNull();
  });
});

test('a branch protection rule names the rule, what happened and who', () => {
  expect(branchProtectionAlert({ action: 'deleted', pattern: 'main', sender: 'someone', repo: REPO, run: RUN })).toBe(
    `Security: the branch protection rule \`main\` was deleted by someone. Check it: <https://github.com/${REPO}/settings/branches|branch settings>. Run: ${RUN}`,
  );
});

test.describe('rulesets, secrets and environments, in the status run', () => {
  const before: Settings = {
    ruleset: { 'Code owners (1)': 'r1' },
    secret: { SLACK_BOT_TOKEN: 's1' },
    environment: { agents: 'e1' },
    'environment-secret': { 'agents/CHESAMEL_BOT_PRIVATE_KEY': 'k1' },
  };

  test('the hidden line reads back, sorted the same way whatever the order', () => {
    const line = settingsLine({ secret: { B: '2', A: '1' } });
    expect(line).toBe(settingsLine({ secret: { A: '1', B: '2' } }));
    expect(settingsOf(`x\n${settingsLine(before)}\n${MARKER}\n`)).toEqual(before);
    expect(settingsOf('no line')).toBeNull();
    expect(settingsOf('<!-- status: settings {bad -->')).toBeNull();
    expect(settingsOf('<!-- status: settings {"secret":{"A":1}} -->')).toBeNull();
  });

  test('the first reading is a baseline: nothing posts', () => {
    expect(settingsChanges(null, before)).toEqual([]);
    expect(settingsAlert([], REPO, RUN)).toBeNull();
  });

  test('an added, changed or removed setting posts its name and a link, never a value', () => {
    const now: Settings = {
      ruleset: { 'Code owners (1)': 'r2' },
      secret: { SLACK_BOT_TOKEN: 's1', NEW_ONE: 'n1' },
      environment: {},
      'environment-secret': { 'agents/CHESAMEL_BOT_PRIVATE_KEY': 'k1' },
    };
    const changes = settingsChanges(before, now);
    expect(changes).toEqual([
      { kind: 'ruleset', name: 'Code owners (1)', how: 'changed' },
      { kind: 'secret', name: 'NEW_ONE', how: 'added' },
      { kind: 'environment', name: 'agents', how: 'removed' },
    ]);
    expect(settingsAlert(changes, REPO, RUN)).toBe(
      [
        'Security: GitHub settings changed since the last status run:',
        `• ruleset \`Code owners (1)\` changed: <https://github.com/${REPO}/settings/rules|check it>`,
        `• Actions secret \`NEW_ONE\` added: <https://github.com/${REPO}/settings/secrets/actions|check it>`,
        `• environment \`agents\` removed: <https://github.com/${REPO}/settings/environments|check it>`,
        `Run: ${RUN}`,
      ].join('\n'),
    );
  });

  test('once kept, the same reading posts nothing again', () => {
    const now: Settings = { ...before, secret: { SLACK_BOT_TOKEN: 's2' } };
    expect(settingsChanges(before, now)).toHaveLength(1);
    const kept = keptSettings(before, now);
    expect(settingsChanges(settingsOf(settingsLine(kept)), now)).toEqual([]);
  });

  test('a kind that couldn’t be read is kept as it was and never alerts; a kind seen for the first time is a baseline', () => {
    const read: Settings = { ruleset: before.ruleset };
    expect(settingsChanges(before, read)).toEqual([]);
    expect(keptSettings(before, read)).toEqual(before);
    expect(settingsChanges({ ruleset: before.ruleset }, before)).toEqual([]);
  });

  test('the line sits above the compared sections: written when only it changed, kept through a rewrite, no edit when nothing changed', () => {
    const old = `_Last updated._\n\n${settingsLine(before)}\n${MARKER}\n\nsections\n`;
    // Nothing changed: no edit.
    expect(withSettings(old, null, before, MARKER)).toBeNull();
    // Only the line changed: the old body with the new line.
    const kept = { ...before, secret: { SLACK_BOT_TOKEN: 's2' } };
    expect(withSettings(old, null, kept, MARKER)).toBe(`_Last updated._\n\n${settingsLine(kept)}\n${MARKER}\n\nsections\n`);
    // A rewrite with no reading keeps the old line.
    const next = `_Last updated later._\n\n${MARKER}\n\nnew sections\n`;
    expect(withSettings(old, next, null, MARKER)).toBe(`_Last updated later._\n\n${settingsLine(before)}\n${MARKER}\n\nnew sections\n`);
    // A first body gets the line.
    expect(withSettings(undefined, next, before, MARKER)).toContain(`${settingsLine(before)}\n${MARKER}`);
    expect(settingsOf(withSettings(undefined, next, before, MARKER))).toEqual(before);
  });
});

test.describe('the Worker: a burst of failed Slack signature checks', () => {
  test('more than 5 in 10 minutes alerts once; older failures drop out', () => {
    let times: number[] = [];
    const alerts: number[] = [];
    let alerted = false;
    for (let i = 0; i < 9; i++) {
      const step = badSignatureStep(times, 1000 + i, alerted);
      times = step.times;
      if (step.alert) {
        alerts.push(i);
        alerted = true;
      }
    }
    expect(alerts).toEqual([BAD_SIGNATURE_LIMIT]);
    // Five old ones and one new: only the new one is inside the window.
    expect(badSignatureStep([1, 2, 3, 4, 5], 1 + BAD_SIGNATURE_WINDOW_SECONDS + 10, false)).toEqual({ times: [611], alert: false });
    expect(badSignatureMessage(6, REPO)).toBe(
      `Security: the Slack relay refused 6 requests with a bad Slack signature in the last 10 minutes, and passed none of them on. If you don't expect this, see <https://github.com/${REPO}/blob/main/docs/agents/incident.md|the incident runbook>.`,
    );
  });

  class FakeKv implements Kv {
    store = new Map<string, { value: string; ttl?: number }>();
    async get(key: string) {
      return this.store.get(key)?.value ?? null;
    }
    async put(key: string, value: string, options?: { expirationTtl?: number }) {
      this.store.set(key, { value, ttl: options?.expirationTtl });
    }
  }

  test('through the handler: 401 every time, one #web-pm message with no words from the requests, nothing dispatched', async () => {
    const kv = new FakeKv();
    const posts: { url: string; body: Record<string, unknown> }[] = [];
    let now = 1_765_100_000;
    const env: Env = { SLACK_SIGNING_SECRET: 'secret', SLACK_BOT_TOKEN: 'xoxb', CHESAMEL_SLACK_APP_ID: '1', CHESAMEL_SLACK_PRIVATE_KEY: 'k', SLACK_EVENTS: kv, GITHUB_REPOSITORY: REPO, ALERT_CHANNEL: 'C0CQ4R2MXMZ' };
    const deps: Deps = {
      now: () => now,
      log: () => {},
      fetch: async (url, init = {}) => {
        posts.push({ url, body: JSON.parse(init.body ?? '{}') });
        return Response.json({ ok: true });
      },
    };
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p) };
    const send = async (raw: string, good = false) => {
      const sig = good ? `v0=${createHmac('sha256', 'secret').update(`v0:${now}:${raw}`).digest('hex')}` : 'v0=00';
      const res = await handle(new Request('https://relay.example/slack', { method: 'POST', headers: { 'x-slack-request-timestamp': String(now), 'x-slack-signature': sig }, body: raw }), env, ctx, deps);
      await Promise.all(pending.splice(0));
      return res.status;
    };
    for (let i = 0; i < 12; i++) {
      expect(await send(`{"secret words":"${i}"}`)).toBe(401);
      now += 10;
    }
    expect(posts.map((p) => p.url)).toEqual(['https://slack.com/api/chat.postMessage']);
    expect(posts[0].body).toEqual({ channel: 'C0CQ4R2MXMZ', text: badSignatureMessage(6, REPO), unfurl_links: false, unfurl_media: false });
    expect(JSON.stringify(posts[0].body)).not.toContain('secret words');
    expect(kv.store.get(BAD_SIGNATURE_ALERTED_KEY)?.ttl).toBe(BAD_SIGNATURE_WINDOW_SECONDS);
    expect(kv.store.get(BAD_SIGNATURE_KEY)?.ttl).toBe(BAD_SIGNATURE_WINDOW_SECONDS);
    // A good signature is never counted.
    const counted = kv.store.get(BAD_SIGNATURE_KEY)!.value;
    await send('{"type":"other"}', true);
    expect(kv.store.get(BAD_SIGNATURE_KEY)!.value).toBe(counted);
  });

  test('a KV failure never stops the refusal', async () => {
    const env = { SLACK_SIGNING_SECRET: 'secret', SLACK_EVENTS: { get: async () => { throw new Error('kv down'); }, put: async () => {} } } as unknown as Env;
    const pending: Promise<unknown>[] = [];
    const logs: string[] = [];
    const res = await handle(new Request('https://relay.example/slack', { method: 'POST', body: '{}' }), env, { waitUntil: (p) => void pending.push(p) }, { now: () => 1, log: (l) => logs.push(l), fetch: async () => Response.json({ ok: true }) });
    await Promise.all(pending);
    expect(res.status).toBe(401);
    expect(logs).toEqual(['bad signature count failed: kv down']);
  });
});

test.describe('the workflows', () => {
  const wf = parse(readFileSync('.github/workflows/security-events.yml', 'utf8'));
  const text = readFileSync('.github/workflows/security-events.yml', 'utf8');

  test('security-events.yml runs on a push to main and on branch protection changes, with no write, no App token and no cron', () => {
    expect(wf.on).toEqual({ push: { branches: ['main'] }, branch_protection_rule: { types: ['created', 'edited', 'deleted'] } });
    expect(wf.permissions).toEqual({});
    for (const [name, job] of Object.entries<any>(wf.jobs)) {
      expect(job.permissions, name).toEqual({ contents: 'read' });
      expect(job.environment, name).toBe('agents');
      const run = job.steps.find((s: any) => s.run);
      expect(run.run, name).toBe('node .github/agents/security-events-run.ts');
      expect(Object.keys(run.env).sort(), name).toEqual(['MODE', 'RUN_URL', 'SLACK_BOT_TOKEN']);
    }
    expect(wf.jobs.merge.steps[0].with['fetch-depth']).toBe(0);
    expect(text).not.toContain('create-github-app-token');
    expect(text).not.toMatch(/cron:/);
  });

  test('status.yml hands status.ts the settings token, the Slack token and its run', () => {
    const status = parse(readFileSync('.github/workflows/status.yml', 'utf8')).jobs.status;
    const run = status.steps.find((s: any) => s.run === 'node .github/agents/status.ts');
    expect(run.env.SETTINGS_TOKEN).toBe('${{ steps.settings-token.outputs.token }}');
    expect(run.env.SLACK_BOT_TOKEN).toBe('${{ secrets.SLACK_BOT_TOKEN }}');
    expect(run.env.RUN_URL).toContain('github.run_id');
  });

});

test.describe('security-events-run.ts, run as the workflow runs it (no Slack token, so it posts nothing)', () => {
  const runScript = (mode: string, event: unknown) => {
    const dir = mkdtempSync(join(tmpdir(), 'security-events-'));
    const path = join(dir, `${mode}.json`);
    writeFileSync(path, JSON.stringify(event));
    const summary = join(dir, `${mode}.md`);
    writeFileSync(summary, '');
    execFileSync('node', ['.github/agents/security-events-run.ts'], {
      env: { PATH: process.env.PATH, MODE: mode, GITHUB_EVENT_PATH: path, GITHUB_REPOSITORY: REPO, RUN_URL: RUN, GITHUB_STEP_SUMMARY: summary },
      encoding: 'utf8',
    });
    return readFileSync(summary, 'utf8');
  };

  test('a merge git can’t compare falls back to the event’s file lists, and says it posted nothing', () => {
    const out = runScript('merge', {
      before: 'b'.repeat(40),
      after: 'c'.repeat(40),
      pusher: { name: 'JagpalSinghKooner' },
      head_commit: { message: 'Something (#77)\n\nbody words' },
      commits: [{ added: ['worker/new.ts'], modified: ['src/a.astro'], removed: [] }],
    });
    expect(out).toContain('Security: a merge to main changed the Worker');
    expect(out).toContain('|#77>');
    expect(out).not.toContain('body words');
    expect(out).toContain('::warning::#web-pm: no SLACK_BOT_TOKEN');
  });

  test('a merge of other files posts nothing', () => {
    expect(runScript('merge', { before: '0'.repeat(40), after: 'nope', commits: [{ modified: ['src/a.astro'] }] })).toContain('nothing to post');
  });

  test('a branch protection event names the rule', () => {
    expect(runScript('branch-protection', { action: 'edited', rule: { name: 'main' }, sender: { login: 'someone' } })).toContain('`main` was edited by someone');
  });
});
